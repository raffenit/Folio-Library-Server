import axios, { AxiosInstance } from 'axios';
import { Platform } from 'react-native';
import { KAVITA_ENDPOINTS, tryEndpoints } from '../config/kavitaEndpoints';
import { storage } from './storage';
import { PROXY_PATH, isProxied, extractTargetUrl, proxyUrl } from '@/config/proxy';
import { credentials, STORAGE_KEYS } from '@/config/credentials';

// ─── Types & Interfaces ─────────────────────────────────────────────────────

/**
 * Dynamic Universal Tunnel Logic
 * Instead of hardcoding proxy URLs, we now stick to the user's original server URL
 * for everything, and only tunnel through the local origin when Bypass CORS is enabled.
 *
 * Credentials are managed centrally via @/config/credentials
 */

export interface KavitaBookInfo {
  pages: number;
  bookTitle?: string;
  lastReadPage?: number;
  chapterId?: number;
  /** Chapter display name/number from the server */
  chapterTitle?: string;
  chapterNumber?: string;
  seriesName?: string;
  volumeNumber?: string;
  isSpecial?: boolean;
  seriesFormat?: number;

  // This allows other properties without errors
  [key: string]: any;
}

export interface Library {
  id: number;
  name: string;
  type: number; // 0=Manga, 1=Comic, 2=Book
  coverImage?: string;
  series: number;
}

export interface Series {
  id: number;
  name: string;           // scanner-controlled, read-only
  originalName: string;
  localizedName?: string; // user-editable display override
  sortName: string;
  summary?: string;
  coverImage?: string;
  libraryId: number;
  libraryName?: string;
  pagesRead: number;
  pages: number;
  userRating: number;
  format: number; // 0=Unknown, 1=Archive(CBZ), 2=Unknown, 3=Epub, 4=PDF
  created: string;
  lastModified: string;
  server?: string;
}

export interface Volume {
  id: number;
  number: number;
  name: string;
  chapters: Chapter[];
  pagesRead: number;
  pages: number;
  coverImage?: string;
}

export interface Chapter {
  id: number;
  number: string;
  range: string;
  title: string;
  pages: number;
  pagesRead: number;
  coverImage?: string;
  volumeId: number;
  isSpecial: boolean;
  summary?: string;
  files: ChapterFile[];
  /** Server-provided ordering; preferred over parsing `number` */
  sortOrder?: number;
  minNumber?: number;
  maxNumber?: number;
  /** Word count reported by the scanner; EPUB/MOBI page counts are estimates */
  wordCount?: number;
}

export interface ChapterFile {
  id: number;
  filePath: string;
  pages: number;
  format: number; // 0=Unknown, 1=Archive(CBZ), 2=Unknown, 3=Epub, 4=PDF, 9=AZW3/MOBI
}

export interface SeriesDetail {
  id: number;
  name: string;           // scanner-controlled, read-only
  localizedName?: string; // user-editable display override
  sortName?: string;
  summary?: string;
  coverImage?: string;
  libraryId: number;
  volumes: Volume[];
}

export interface Collection {
  id: number;
  title: string;
  promoted: boolean;
  coverImage?: string;
  summary?: string;
}

export interface Genre {
  id: number;
  title: string;
}

export interface Tag {
  id: number;
  title: string;
}

// The metadata object returned by GET /api/Series/metadata?seriesId=X
export interface SeriesMetadata {
  id: number;
  seriesId: number;
  summary?: string;
  genres: Genre[];
  tags: Tag[];
  writers?: { id: number; name: string }[];
  coverArtists?: { id: number; name: string }[];
  publishers?: { id: number; name: string }[];
  characters?: { id: number; name: string }[];
  pencillers?: { id: number; name: string }[];
  inkers?: { id: number; name: string }[];
  colorists?: { id: number; name: string }[];
  letterers?: { id: number; name: string }[];
  editors?: { id: number; name: string }[];
  translators?: { id: number; name: string }[];
  ageRating?: number;
  releaseYear?: number;
  language?: string;
  maxCount?: number;
  totalCount?: number;
  publicationStatus?: number;
}

export interface BookTocEntry {
  title: string;
  page: number;
  children?: BookTocEntry[];
}

/**
 * Combined filter selection for getSeriesFiltered. Within a type ids are
 * OR'd; across types AND'd. Empty/undefined arrays mean "no filter".
 */
export interface SeriesFilterSelection {
  libraryIds?: number[];
  collectionIds?: number[];
  genreIds?: number[];
  tagIds?: number[];
  authorIds?: number[];
}

export interface ChapterInfo {
  chapterId: number;
  seriesId: number;
  volumeId: number;
  libraryId: number;
  pages: number;
  lastReadPage?: number; // Add this here
  title?: string;
  fileName?: string;
  isSpecial: boolean;
  /** Server-provided display fields (ChapterInfoDto) */
  chapterNumber?: string;
  chapterTitle?: string;
  seriesName?: string;
  volumeNumber?: string;
  seriesTotalPages?: number;
  seriesTotalPagesRead?: number;
}

// Format preference order: PDF (4) > EPUB (3) > Archive/CBZ (1) > other
// Lower return value = higher preference
function formatPriority(fmt: number): number {
  if (fmt === 4) return 0; // PDF — highest preference
  if (fmt === 3) return 1; // EPUB
  if (fmt === 1) return 2; // Archive/CBZ
  return 3;                // Unknown / Azw3 / Mobi etc.
}

// Given a list of chapter files, return the one with the best (lowest priority) format
export function pickBestFile(files: ChapterFile[]): ChapterFile | undefined {
  if (!files?.length) return undefined;
  return [...files].sort((a, b) => formatPriority(a.format) - formatPriority(b.format))[0];
}

// Given a chapter, return its effective format using pickBestFile
export function chapterEffectiveFormat(chapter: Chapter): number {
  const best = pickBestFile(chapter.files);
  return best?.format ?? chapter.files?.[0]?.format ?? 0;
}

// ─── KavitaAPI Class ────────────────────────────────────────────────────────

class KavitaAPI {
  private client: AxiosInstance;
  private serverUrl: string = '';
  private apiKey: string = '';
  private username: string = '';
  private password: string = '';
  private jwtToken: string = '';
  private progressTrackingEnabled: boolean = true;
  private proxyOrigin: string | null = null;
  private detectedEndpoints: Map<string, string> = new Map();
  private serverVersion: string | null = null;
  private lastSeriesTotal: number | null = null;
  // Scoped (library/collection) filters fetch all candidates then slice — cache
  // them per selection so infinite-scroll pages don't refetch everything.
  private filteredCacheKey: string = '';
  private filteredCache: Series[] | null = null;

  private invalidateFilteredCache(): void {
    this.filteredCacheKey = '';
    this.filteredCache = null;
  }

  /**
   * Kavita returns pagination metadata in the X-Pagination response header
   * (JSON body), not the payload. Capture the total so the UI can show a
   * real series count instead of the number of items loaded so far.
   */
  private capturePaginationTotal(headers: any): number | null {
    const raw = headers?.['x-pagination'];
    if (!raw || typeof raw !== 'string') return null;
    try {
      const p = JSON.parse(raw);
      const total = p.totalCount ?? p.TotalCount ?? p.total ?? p.totalItemsCount;
      if (typeof total === 'number') {
        this.lastSeriesTotal = total;
        return total;
      }
    } catch { /* malformed header — ignore */ }
    return null;
  }

  /** Total series count from the most recent paginated query, if reported. */
  getLastSeriesTotal(): number | null {
    return this.lastSeriesTotal;
  }

  /** Reset before each fetch so a missing header doesn't leak a stale total. */
  clearLastSeriesTotal(): void {
    this.lastSeriesTotal = null;
  }

  /** Extract a plain array from .NET or wrapped API responses */
  private extractArray(data: any): any[] {
    if (Array.isArray(data)) return data;
    if (data?.$values && Array.isArray(data.$values)) return data.$values;
    if (data?.libraries && Array.isArray(data.libraries)) return data.libraries;
    if (data?.items && Array.isArray(data.items)) return data.items;
    if (data?.results && Array.isArray(data.results)) return data.results;
    if (data?.data && Array.isArray(data.data)) return data.data;
    return [];
  }

  // ── Series filter queries ──────────────────────────────────────────────────
  // Kavita v0.8+ exposes POST /api/Series/all-v2 and /api/Series/v2 which take a
  // SeriesFilterV2Dto body; pagination is via UserParams *query* params (1-based
  // pageNumber). Unknown body fields are silently ignored, so the legacy flat
  // {tags:[id]} body returns the full unfiltered list on these endpoints.
  // Older Kavita only had /api/Series/all with the flat FilterDto body, so we try
  // both shapes and normalize array / PagedList responses.

  // SeriesFilterField values (Kavita.Models/DTOs/Filtering/v2/FilterFields)
  private static readonly FIELD_SUMMARY = 0;
  private static readonly FIELD_NAME = 1;
  private static readonly FIELD_TAGS = 6;
  private static readonly FIELD_WRITERS = 17;
  private static readonly FIELD_GENRES = 18;
  // FilterComparison.Contains — "value is within any of the entities" (IList)
  private static readonly CMP_CONTAINS = 5;
  // FilterComparison.Matches — SQL LIKE %value%, fuzzy text match
  private static readonly CMP_MATCHES = 7;
  // SeriesSortField.SortName
  private static readonly SORT_NAME = 1;
  // FilterCombination.Or / And
  private static readonly COMBO_OR = 0;
  private static readonly COMBO_AND = 1;

  private static readonly SERIES_FILTER_V2_ENDPOINTS = ['/api/Series/all-v2', '/api/Series/v2'];
  private static readonly SERIES_FILTER_LEGACY_ENDPOINTS = ['/api/Series/all', '/api/series/all'];

  /**
   * Query series filtered by tag or genre ids.
   * Returns null when every endpoint failed (distinguishes "no matches" from
   * "API unreachable" so callers like tag deletion don't silently no-op).
   */
  private async querySeriesByMetadataIds(
    field: number,
    ids: number[],
    legacyKey?: 'tags' | 'genres',
    page: number = 0,
    pageSize: number = 30,
  ): Promise<Series[] | null> {
    // v2 filter protocol — correct field/comparison/value shape
    const v2Body = {
      statements: ids.map(id => ({
        field,
        comparison: KavitaAPI.CMP_CONTAINS,
        value: String(id),
      })),
      combination: KavitaAPI.COMBO_AND,
      sortOptions: { sortField: KavitaAPI.SORT_NAME, isAscending: true },
      limitTo: 0,
    };
    for (const endpoint of KavitaAPI.SERIES_FILTER_V2_ENDPOINTS) {
      try {
        const res = await this.client.post(endpoint, v2Body, {
          params: { pageNumber: page + 1, pageSize },
        });
        // PagedList<T> serializes as a bare JSON array; extractArray also
        // unwraps { results: [...] } just in case.
        if (Array.isArray(res.data) || Array.isArray(res.data?.results)) {
          this.capturePaginationTotal(res.headers);
          return this.extractArray(res.data);
        }
      } catch { /* try next endpoint */ }
    }

    // Legacy flat FilterDto body — only correct on pre-v2 endpoints.
    // Skipped when legacyKey is undefined (e.g. writers): the legacy
    // endpoint would ignore the unknown field and return ALL series,
    // which callers like author deletion must never treat as a match.
    if (!legacyKey) return null;
    const legacyBody = {
      [legacyKey]: ids,
      pageNumber: page,
      pageSize,
    };
    for (const endpoint of KavitaAPI.SERIES_FILTER_LEGACY_ENDPOINTS) {
      try {
        const res = await this.client.post(endpoint, legacyBody);
        if (Array.isArray(res.data)) {
          this.capturePaginationTotal(res.headers);
          return res.data;
        }
      } catch { /* try next endpoint */ }
    }

    return null;
  }

  /** All Kavita writers (people with role=Writer). Returns [] on failure. */
  async getWriters(): Promise<{ id: number; name: string }[]> {
    try {
      const res = await this.client.get('/api/Metadata/people-by-role', { params: { role: 3 } });
      return this.extractArray(res.data)
        .map((p: any) => ({ id: p.id, name: p.name ?? '' }))
        .filter((p: { id: number; name: string }) => p.id != null);
    } catch {
      return [];
    }
  }

  /**
   * Multi-field library search: fuzzy (LIKE %q%) on series name and summary,
   * OR-matched against every tag/genre/writer whose name contains q.
   * Returns null when every endpoint failed so callers can fall back.
   */
  async searchSeries(query: string, page = 0, pageSize = 50): Promise<Series[] | null> {
    const q = query.trim();
    if (!q) return this.searchSeriesByName('', page, pageSize);
    const lower = q.toLowerCase();

    const statements: any[] = [
      { field: KavitaAPI.FIELD_NAME, comparison: KavitaAPI.CMP_MATCHES, value: q },
      { field: KavitaAPI.FIELD_SUMMARY, comparison: KavitaAPI.CMP_MATCHES, value: q },
    ];

    // Resolve metadata names → ids so e.g. "dune" also finds books tagged,
    // genre'd, or written by something matching the term.
    const [genres, tags, writers] = await Promise.all([
      this.getGenres().catch(() => [] as Genre[]),
      this.getTags().catch(() => [] as Tag[]),
      this.getWriters().catch(() => [] as { id: number; name: string }[]),
    ]);
    const idsMatching = (list: { id: number; title?: string; name?: string }[]) =>
      list.filter(x => (x.title ?? x.name ?? '').toLowerCase().includes(lower)).map(x => x.id);

    const genreIds = idsMatching(genres);
    const tagIds = idsMatching(tags);
    const writerIds = idsMatching(writers);
    if (genreIds.length) {
      statements.push({ field: KavitaAPI.FIELD_GENRES, comparison: KavitaAPI.CMP_CONTAINS, value: genreIds.join(',') });
    }
    if (tagIds.length) {
      statements.push({ field: KavitaAPI.FIELD_TAGS, comparison: KavitaAPI.CMP_CONTAINS, value: tagIds.join(',') });
    }
    if (writerIds.length) {
      statements.push({ field: KavitaAPI.FIELD_WRITERS, comparison: KavitaAPI.CMP_CONTAINS, value: writerIds.join(',') });
    }

    const body = {
      statements,
      combination: KavitaAPI.COMBO_OR,
      sortOptions: { sortField: KavitaAPI.SORT_NAME, isAscending: true },
      limitTo: 0,
    };
    for (const endpoint of KavitaAPI.SERIES_FILTER_V2_ENDPOINTS) {
      try {
        const res = await this.client.post(endpoint, body, {
          params: { pageNumber: page + 1, pageSize },
        });
        if (Array.isArray(res.data) || Array.isArray(res.data?.results)) {
          this.capturePaginationTotal(res.headers);
          return this.extractArray(res.data);
        }
      } catch { /* try next endpoint */ }
    }
    return null;
  }

  /**
   * Search series by name via the v2 SeriesName filter field.
   * Empty query returns the first page of all series (used by pickers that
   * must see the whole library, not just the currently loaded page).
   * Returns null when every endpoint failed so callers can fall back.
   */
  async searchSeriesByName(query: string, page = 0, pageSize = 50): Promise<Series[] | null> {
    const trimmed = query.trim();
    const body = {
      statements: trimmed
        ? [{ field: KavitaAPI.FIELD_NAME, comparison: KavitaAPI.CMP_CONTAINS, value: trimmed }]
        : [],
      combination: KavitaAPI.COMBO_AND,
      sortOptions: { sortField: KavitaAPI.SORT_NAME, isAscending: true },
      limitTo: 0,
    };
    for (const endpoint of KavitaAPI.SERIES_FILTER_V2_ENDPOINTS) {
      try {
        const res = await this.client.post(endpoint, body, {
          params: { pageNumber: page + 1, pageSize },
        });
        if (Array.isArray(res.data) || Array.isArray(res.data?.results)) {
          this.capturePaginationTotal(res.headers);
          return this.extractArray(res.data);
        }
      } catch { /* try next endpoint */ }
    }
    return null;
  }

  /** Check if a JWT token has expired by decoding its payload */
  private isJwtExpired(token: string): boolean {
    try {
      const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const pad = 4 - (base64.length % 4);
      const padded = base64 + (pad < 4 ? '='.repeat(pad) : '');
      const payload = JSON.parse(atob(padded));
      if (payload.exp) return Date.now() >= payload.exp * 1000;
      return false;
    } catch {
      return true;
    }
  }

  constructor() {
    // 1. Pull the URL from the environment variable as the "Source of Truth"
    const envUrl = process.env.EXPO_PUBLIC_KAVITA_URL || '';
    
    this.client = axios.create({ 
      baseURL: envUrl, // Set it immediately in the constructor
      timeout: 30000 
    });

    this.client.interceptors.request.use((config) => {
      // ── Proxy Mode ──────────────────────────────────────────────────────────
      // Build the full target URL (including auth) and wrap it in /dynamic-proxy?url=
      // When baseURL is set, Axios prepends it BEFORE the interceptor runs,
      // making config.url an absolute URL. Check for /api/ in both cases.
      const url = config.url || '';
      const isApiPath = url.startsWith('/api/') || url.includes('/api/');
      const shouldProxy = this.proxyOrigin && isApiPath && !isProxied(url);
      if (shouldProxy) {
        // Ensure we use the RAW server URL as the base for the proxy target.
        let rawTargetBase = this.serverUrl;
        const extractedTarget = extractTargetUrl(rawTargetBase);
        if (extractedTarget) {
          rawTargetBase = extractedTarget;
        } else if (rawTargetBase.includes(PROXY_PATH)) {
          // Fallback for edge cases
          const parts = rawTargetBase.split(PROXY_PATH);
          rawTargetBase = decodeURIComponent(parts[parts.length - 1]);
        }
        rawTargetBase = rawTargetBase.replace(/\/$/, '');

        // Split any existing params out of config.url (avoids double-? bug)
        const [cleanPath, existingSearch] = config.url!.split('?');
        const merged = new URLSearchParams(existingSearch || '');

        // Merge config.params first
        if (config.params) {
          Object.entries(config.params).forEach(([k, v]) => merged.set(k, String(v)));
        }
        // Kavita authenticates via Authorization header (forwarded by proxy).
        // For the /authenticate endpoint specifically, we need apiKey as a param.
        if (!this.jwtToken && this.apiKey) {
          merged.set('apiKey', this.apiKey);
          merged.set('pluginName', 'Folio');
        }

        const qs = merged.toString();
        const fullTarget = qs ? `${rawTargetBase}${cleanPath}?${qs}` : `${rawTargetBase}${cleanPath}`;

        if (__DEV__) {
          console.log(`[Kavita Proxy] ${config.method?.toUpperCase()} ${fullTarget}`);
        }

        config.url = this.proxyOrigin + encodeURIComponent(fullTarget);
        config.baseURL = '';
        config.params = undefined;
        config.headers = config.headers || {};
        if (this.jwtToken) {
          config.headers.Authorization = `Bearer ${this.jwtToken}`;
          console.log(`[Kavita Proxy] Added JWT auth header: Bearer ${this.jwtToken.substring(0, 20)}...`);
        } else if (this.apiKey) {
          console.log('[Kavita Proxy] No JWT, using API key as param');
        } else {
          console.warn('[Kavita Proxy] No JWT or API key - request may fail');
        }
        return config;
      }

      // ── Direct Mode ─────────────────────────────────────────────────────────
      if (__DEV__) {
        console.log(`Kavita Request: ${config.method?.toUpperCase()} ${config.baseURL}${config.url}`);
      }

      if (this.jwtToken) {
        config.headers.Authorization = `Bearer ${this.jwtToken}`;
      } else if (this.apiKey && config.url) {
        // Add API key as query parameter when JWT is not available
        const separator = config.url.includes('?') ? '&' : '?';
        config.url = `${config.url}${separator}apiKey=${encodeURIComponent(this.apiKey)}`;
      }
      return config;
    });

    // Response interceptor: on 401, clear expired JWT and retry with API key
    this.client.interceptors.response.use(
      (response) => response,
      async (error) => {
        const originalConfig = error.config;
        if (error.response?.status === 401 && this.jwtToken && !originalConfig?._kavitaRetry) {
          console.log('[KavitaAPI] JWT rejected (401), clearing token and retrying with API key');
          this.jwtToken = '';
          delete this.client.defaults.headers.common['Authorization'];
          originalConfig._kavitaRetry = true;
          return this.client(originalConfig);
        }
        return Promise.reject(error);
      }
    );
  } // end constructor

  setProxy(origin: string | null) {
    this.proxyOrigin = origin;
  }

  getProxyOrigin(): string | null {
    return this.proxyOrigin;
  }

  async initialize() {
    try {
      const storedUrl = await credentials.kavita.getServerUrl();
      const storedKey = await credentials.kavita.getApiKey();
      const storedUsername = await credentials.kavita.getUsername();
      const storedPassword = await credentials.kavita.getPassword();
      this.progressTrackingEnabled = await credentials.kavita.isProgressTrackingEnabled();

      console.log('[KavitaAPI] Initialize - URL:', storedUrl ? 'set' : 'missing', 'User:', storedUsername ? 'set' : 'missing');

      if (storedUrl) {
        this.setServer(storedUrl, storedKey || '');

        // Load username/password for JWT auth
        if (storedUsername) this.username = storedUsername;
        if (storedPassword) this.password = storedPassword;

        // Try to load JWT token (profile-specific)
        const storedJwt = await credentials.kavita.getJwtToken();
        console.log('[KavitaAPI] Initialize - JWT:', storedJwt ? `present (${storedJwt.substring(0, 20)}...)` : 'missing');
        if (storedJwt) {
          if (this.isJwtExpired(storedJwt)) {
            console.log('[KavitaAPI] Stored JWT expired, clearing and will re-authenticate');
            this.jwtToken = '';
            await credentials.kavita.setJwtToken('');
            delete this.client.defaults.headers.common['Authorization'];
          } else {
            this.jwtToken = storedJwt;
            this.client.defaults.headers.common['Authorization'] = `Bearer ${this.jwtToken}`;
          }
        }
      }
    } catch (e) {
      console.error('Failed to initialize KavitaAPI', e);
    }
  }

  async setProgressTrackingEnabled(enabled: boolean): Promise<void> {
    this.progressTrackingEnabled = enabled;
    await credentials.kavita.setProgressTracking(enabled);
  }

  // ── Version & Endpoint Detection ─────────────────────────────────────────────

  async detectServerVersion(): Promise<void> {
    if (this.serverVersion) {
      console.log('[KavitaAPI] Server version already detected:', this.serverVersion);
      return;
    }

    try {
      // Try to get version from headers on a simple endpoint
      const response = await this.client.get('/api/Account');
      const version = response.headers['x-kavita-version'] ||
                      response.headers['x-version'] ||
                      response.headers['server'];
      if (version) {
        this.serverVersion = version;
        console.log('[KavitaAPI] Detected server version from headers:', version);
      }
    } catch (e) {
      console.log('[KavitaAPI] Could not detect version from headers, will use endpoint detection');
    }
  }

  async getEndpointForType(type: 'libraries' | 'series' | 'seriesByLibrary'): Promise<string> {
    const cacheKey = `${this.serverUrl}:${type}`;
    if (this.detectedEndpoints.has(cacheKey)) {
      console.log(`[KavitaAPI] Using cached endpoint for ${type}:`, this.detectedEndpoints.get(cacheKey));
      return this.detectedEndpoints.get(cacheKey)!;
    }

    const endpoints: readonly string[] = type === 'libraries'
      ? KAVITA_ENDPOINTS.libraries
      : type === 'series'
      ? KAVITA_ENDPOINTS.series.all
      : KAVITA_ENDPOINTS.series.byLibrary;

    // Try endpoints and cache the working one
    for (const endpoint of endpoints) {
      try {
        if (type === 'libraries') {
          const response = await this.client.get(endpoint);
          // Treat 204 (No Content) as failure - endpoint not working
          if (response.status === 204) {
            console.log(`[KavitaAPI] Endpoint ${endpoint} returned 204 (No Content) for ${type}`);
            continue;
          }
          if (Array.isArray(response.data) && response.data.length > 0) {
            this.detectedEndpoints.set(cacheKey, endpoint);
            console.log(`[KavitaAPI] Detected working endpoint for ${type}:`, endpoint);
            return endpoint;
          }
        } else {
          // For series endpoints, we need to make a POST request
          const response = await this.client.post(endpoint, {
            libraries: [0], // Dummy library ID for testing
            pageNumber: 0,
            pageSize: 1,
          });
          // Treat 204 (No Content) as failure - endpoint not working
          if (response.status === 204) {
            console.log(`[KavitaAPI] Endpoint ${endpoint} returned 204 (No Content) for ${type}`);
            continue;
          }
          if (Array.isArray(response.data)) {
            this.detectedEndpoints.set(cacheKey, endpoint);
            console.log(`[KavitaAPI] Detected working endpoint for ${type}:`, endpoint);
            return endpoint;
          }
        }
      } catch (e: any) {
        console.log(`[KavitaAPI] Endpoint ${endpoint} failed for ${type}:`, e.response?.status);
        continue;
      }
    }

    // If no endpoint returned data, don't cache anything
    // This allows the fallback logic in getLibraries to work properly
    console.log(`[KavitaAPI] No working endpoint found for ${type}, will try fallback`);
    return endpoints[0];
  }

  private setServer(url: string, key: string) {
    let clean = url.trim().replace(/\/$/, '');
    
    // If the URL is already a proxy URL, extract the inner target
    const extractedTarget = extractTargetUrl(clean);
    if (extractedTarget) {
      clean = extractedTarget.replace(/\/$/, '');
    }

    if (!/^https?:\/\//i.test(clean)) clean = 'http://' + clean;
    
    this.serverUrl = clean;
    this.apiKey = key;
    this.client.defaults.baseURL = clean;
  }

  async saveCredentials(serverUrl: string, username: string, password: string, apiKey?: string) {
    this.setServer(serverUrl, apiKey || '');
    this.username = username;
    this.password = password;
    await credentials.kavita.setServerUrl(this.serverUrl);
    if (username) await credentials.kavita.setUsername(username);
    if (password) await credentials.kavita.setPassword(password);
    if (apiKey) {
      await credentials.kavita.setApiKey(apiKey);
    }
  }

  async loadCredentials() {
    const storedUrl = await credentials.kavita.getServerUrl();
    const storedKey = await credentials.kavita.getApiKey();

    if (storedUrl && storedKey) {
      this.setServer(storedUrl, storedKey);
    }
  }

  async clearCredentials() {
    this.serverUrl = '';
    this.apiKey = '';
    this.username = '';
    this.password = '';
    this.client.defaults.baseURL = '';
    await credentials.kavita.clearAll();
  }

  async validateApiKey(): Promise<boolean> {
    // Temporarily bypass JWT so the API key is tested directly
    const savedJwt = this.jwtToken;
    this.jwtToken = '';
    try {
      const response = await this.client.get('/api/Library');
      // API key works — keep JWT cleared if it was expired, otherwise restore it
      if (savedJwt && !this.isJwtExpired(savedJwt)) {
        this.jwtToken = savedJwt;
      }
      return response.status >= 200 && response.status < 300;
    } catch (error: any) {
      console.error('[KavitaAPI] API key validation failed:', error?.response?.status, error?.message);
      // Only restore JWT if it's still valid; otherwise leave it cleared
      if (savedJwt && !this.isJwtExpired(savedJwt)) {
        this.jwtToken = savedJwt;
      }
      return false;
    }
  }

  async login(): Promise<boolean> {
    // If we already have a valid (non-expired) JWT token, we're authenticated
    if (this.jwtToken && !this.isJwtExpired(this.jwtToken)) {
      return true;
    }

    // If no username/password, we can't JWT login — but API key may still work
    if (!this.username || !this.password) {
      console.log('[KavitaAPI] No JWT credentials, skipping login');
      return false;
    }

    try {
      // New Kavita versions use JWT authentication via Account/login
      const response = await this.client.post('/api/Account/login', {
        username: this.username,
        password: this.password,
      });

      if (response.data?.token) {
        this.jwtToken = response.data.token;

        // CRITICAL: Set the default header so future requests aren't 401
        this.client.defaults.headers.common['Authorization'] = `Bearer ${this.jwtToken}`;

        await credentials.kavita.setJwtToken(this.jwtToken);
        console.log('[KavitaAPI] JWT login successful');
        return true;
      }
      return false;
    } catch (error: any) {
      const status = error?.response?.status;
      const message = error?.response?.data || error?.message;
      console.error('[KavitaAPI] Login error:', status, message);

      // 404 might mean old Kavita version - try deprecated Plugin API
      if (status === 404 && this.apiKey) {
        console.log('[KavitaAPI] Falling back to deprecated Plugin API...');
        try {
          const response = await this.client.get('/api/Plugin/authenticate', {
            params: {
              apiKey: this.apiKey,
              pluginName: 'Folio'
            },
          });
          if (response.data?.token) {
            this.jwtToken = response.data.token;
            this.client.defaults.headers.common['Authorization'] = `Bearer ${this.jwtToken}`;
            await credentials.kavita.setJwtToken(this.jwtToken);
            return true;
          }
        } catch (pluginError: any) {
          console.error('[KavitaAPI] Plugin API also failed:', pluginError?.response?.status);
          return false;
        }
      }

      return false;
    }
  }

  async logout() {
    this.jwtToken = '';
    this.apiKey = '';
    this.username = '';
    this.password = '';
    this.serverUrl = '';
    await credentials.kavita.clearJwtToken();
    await credentials.kavita.clearAll();
  }

  isAuthenticated(): boolean { return !!this.jwtToken; }

  hasCredentials(): boolean {
    // API key is the baseline requirement; JWT (username/password) is optional for progress tracking
    if (this.proxyOrigin) return !!this.apiKey || (!!this.username && !!this.password);
    return !!this.serverUrl && (!!this.apiKey || (!!this.username && !!this.password));
  }

  isProgressTrackingEnabled(): boolean {
    return this.progressTrackingEnabled;
  }

  getServerUrl(): string { return this.serverUrl; }
  getToken(): string { return this.jwtToken; }
  getApiKey(): string { return this.apiKey; }
  getUsername(): string { return this.username; }
  getPassword(): string { return this.password; }

  // ── Libraries ───────────────────────────────────────────────────────────────

  async getLibraries(): Promise<Library[]> {
    console.log('[KavitaAPI] getLibraries() called. JWT:', !!this.jwtToken, 'APIKey:', !!this.apiKey);

    // Try to detect server version first
    await this.detectServerVersion();

    // Try all library endpoints directly (bypassing endpoint detection for libraries)
    // This ensures we don't get stuck with a cached non-working endpoint
    for (const endpoint of KAVITA_ENDPOINTS.libraries) {
      try {
        console.log(`[KavitaAPI] Trying ${endpoint}...`);
        const response = await this.client.get(endpoint);
        console.log(`[KavitaAPI] ${endpoint} response:`, response.status,
          Array.isArray(response.data) ? `${response.data.length} items` : typeof response.data);

        // Treat 204 as failure
        if (response.status === 204) {
          console.log(`[KavitaAPI] ${endpoint} returned 204 (No Content)`);
          continue;
        }

        const data = this.extractArray(response.data);
        if (data.length > 0) {
          console.log('[KavitaAPI] Returning libraries:', data.length);
          return data;
        }
      } catch (error: any) {
        console.warn(`[KavitaAPI] ${endpoint} failed:`, error.response?.status, error.message);
      }
    }

    // Fallback 1: discover libraries from on-deck series
    const libraryMap = new Map<number, Library>();
    try {
      console.log(`[KavitaAPI] Trying fallback ${KAVITA_ENDPOINTS.onDeck}...`);
      const response = await this.client.post(KAVITA_ENDPOINTS.onDeck, {
        pageNumber: 1,
        pageSize: 100,
        libraryId: 0
      });
      console.log(`[KavitaAPI] ${KAVITA_ENDPOINTS.onDeck} response:`, response.status,
        Array.isArray(response.data) ? `${response.data.length} items` : typeof response.data);

      const data = this.extractArray(response.data);
      if (data.length > 0) {
        data.forEach((series: any) => {
          if (series.libraryId && !libraryMap.has(series.libraryId)) {
            libraryMap.set(series.libraryId, {
              id: series.libraryId,
              name: series.libraryName || `Library ${series.libraryId}`,
              type: typeof series.libraryType === 'number' ? series.libraryType : 0,
              series: 0
            });
          }
        });
        console.log('[KavitaAPI] Extracted libraries from on-deck:', libraryMap.size);
      }
    } catch (error: any) {
      console.warn(`[KavitaAPI] ${KAVITA_ENDPOINTS.onDeck} failed:`, error.response?.status, error.message);
    }

    // Fallback 2: try common library IDs (1-20) to discover additional libraries
    console.log('[KavitaAPI] Trying fallback: probing common library IDs...');
    const commonLibraryIds = Array.from({ length: 20 }, (_, i) => i + 1); // 1-20

    for (const libId of commonLibraryIds) {
      try {
        // Try to fetch series from this library ID to see if it exists
        for (const endpoint of KAVITA_ENDPOINTS.series.byLibrary) {
          try {
            const response = await this.client.post(endpoint, {
              libraryId: libId,
              pageNumber: 0,
              pageSize: 1, // Only need 1 series to confirm library exists
            });
            if (Array.isArray(response.data) && response.data.length > 0) {
              const series = response.data[0];
              if (series.libraryId && !libraryMap.has(series.libraryId)) {
                libraryMap.set(series.libraryId, {
                  id: series.libraryId,
                  name: series.libraryName || `Library ${series.libraryId}`,
                  type: typeof series.libraryType === 'number' ? series.libraryType : 0,
                  series: 0
                });
                console.log(`[KavitaAPI] Discovered library ${series.libraryId}: ${series.libraryName || 'Unknown'}`);
              }
              break; // Found this library, move to next ID
            }
          } catch (error: any) {
            // Library might not exist, try next endpoint
            continue;
          }
        }
      } catch (error: any) {
        // Library doesn't exist, continue
        continue;
      }
    }

    // Fallback 3: extract libraries from all series via direct endpoint call
    // (Do NOT call getAllSeries() — it calls getLibraries() which would recurse)
    try {
      console.log('[KavitaAPI] Fallback: extracting libraries from all series...');
      const endpoint = await this.getEndpointForType('series');

      // Fetch a large batch of series without library filter
      const response = await this.client.post(endpoint, {
        pageNumber: 0,
        pageSize: 1000,
      });

      const seriesData = Array.isArray(response.data) ? response.data : [];
      console.log(`[KavitaAPI] Series fallback fetched ${seriesData.length} series`);

      for (const series of seriesData) {
        if (series.libraryId && !libraryMap.has(series.libraryId)) {
          libraryMap.set(series.libraryId, {
            id: series.libraryId,
            name: series.libraryName || `Library ${series.libraryId}`,
            type: typeof series.libraryType === 'number' ? series.libraryType : 0,
            series: 0
          });
          console.log(`[KavitaAPI] Discovered library ${series.libraryId} from series: ${series.libraryName || 'Unknown'}`);
        }
      }
    } catch (e: any) {
      console.warn('[KavitaAPI] Series-based library extraction failed:', e.message);
    }

    const finalLibraries = Array.from(libraryMap.values());
    if (finalLibraries.length > 0) {
      console.log('[KavitaAPI] Returning total discovered libraries:', finalLibraries.length);
      return finalLibraries;
    }

    console.warn('[KavitaAPI] All library endpoints failed');
    return [];
  }

  // ── Series ──────────────────────────────────────────────────────────────────

  async getSeriesForLibrary(libraryId: number, page = 0, pageSize = 30): Promise<Series[]> {
    console.log(`[KavitaAPI] getSeriesForLibrary(${libraryId}) called`);

    // The /api/Series/v2 endpoint ignores the libraries filter and returns ALL series.
    // We fetch all series and filter client-side, then paginate.
    const endpoint = await this.getEndpointForType('series');

    try {
      console.log(`[KavitaAPI] Using detected endpoint: ${endpoint}`);
      const response = await this.client.post(endpoint, {
        pageNumber: 0,
        pageSize: 1000, // Fetch large batch to filter client-side
      });

      const allSeries = Array.isArray(response.data) ? response.data : [];
      console.log(`[KavitaAPI] ${endpoint} returned ${allSeries.length} total series`);

      // Client-side filter by libraryId
      const filtered = allSeries.filter((s: any) => s.libraryId === libraryId);
      console.log(`[KavitaAPI] Filtered to ${filtered.length} series for library ${libraryId}`);
      // Filtering is client-side, so the pagination header (if any) describes
      // the unfiltered set — the filtered count IS the true total here.
      this.lastSeriesTotal = filtered.length;

      // Apply pagination client-side
      const start = page * pageSize;
      const paginated = filtered.slice(start, start + pageSize);
      console.log(`[KavitaAPI] Returning page ${page} (${paginated.length} items)`);
      return paginated;
    } catch (error: any) {
      console.warn(`[KavitaAPI] Detected endpoint ${endpoint} failed:`, error.response?.status, error.message);
    }

    console.error(`[KavitaAPI] All series endpoints failed for library ${libraryId}`);
    return [];
  }

  async getAllSeries(page = 0, pageSize = 30): Promise<Series[]> {
    // Kavita API requires a library context for /api/Series/all
    // So we first get all libraries, then fetch series from each
    console.log('[KavitaAPI] getAllSeries() called. JWT:', !!this.jwtToken, 'APIKey:', !!this.apiKey);
    try {
      const libraries = await this.getLibraries();
      console.log('[KavitaAPI] getLibraries returned:', libraries ? `${libraries.length} libraries` : 'null');
      if (!libraries || libraries.length === 0) {
        console.warn('[KavitaAPI] No libraries found - cannot fetch series');
        return [];
      }

      const libraryIds = libraries.map(l => l.id);
      console.log(`[KavitaAPI] Fetching series from ${libraryIds.length} libraries:`, libraryIds);

      // Use endpoint detection to find the working endpoint
      const endpoint = await this.getEndpointForType('series');

      try {
        console.log(`[KavitaAPI] Using detected endpoint: ${endpoint}`);
        const response = await this.client.post(endpoint, {
          libraries: libraryIds,
          pageNumber: page,
          pageSize,
        });
        console.log(`[KavitaAPI] ${endpoint} response:`, response.status,
          Array.isArray(response.data) ? `${response.data.length} series` : typeof response.data);
        if (Array.isArray(response.data)) {
          this.capturePaginationTotal(response.headers);
          return response.data;
        }
      } catch (error: any) {
        console.warn(`[KavitaAPI] Detected endpoint ${endpoint} failed:`, error.response?.status, error.message);
      }

      // Fallback: fetch series for each library individually
      console.log('[KavitaAPI] Falling back to per-library series fetching...');
      const allSeries: Series[] = [];
      // Each library reports its own total in the pagination header — sum them
      // for the grand total (a single header would only describe one library).
      let fallbackTotal = 0;
      for (const library of libraries) {
        // Use endpoint detection for byLibrary endpoints
        const byLibraryEndpoint = await this.getEndpointForType('seriesByLibrary');
        try {
          console.log(`[KavitaAPI] Fetching series for library ${library.id} from ${byLibraryEndpoint}...`);
          const response = await this.client.post(byLibraryEndpoint, {
            libraryId: library.id,
            pageNumber: page,
            pageSize,
          });
          if (Array.isArray(response.data)) {
            console.log(`[KavitaAPI] Library ${library.id} (${byLibraryEndpoint}): ${response.data.length} series`);
            const t = this.capturePaginationTotal(response.headers);
            if (t !== null) fallbackTotal += t;
            allSeries.push(...response.data);
          }
        } catch (error: any) {
          console.warn(`[KavitaAPI] Library ${library.id} ${byLibraryEndpoint} failed:`, error.response?.status);
        }
      }

      if (allSeries.length > 0) {
        console.log('[KavitaAPI] Total series from all libraries:', allSeries.length);
        if (fallbackTotal > 0) this.lastSeriesTotal = fallbackTotal;
        return allSeries;
      }

      console.error('[KavitaAPI] All series fetching methods failed');
      return [];
    } catch (error: any) {
      console.error('[KavitaAPI] getAllSeries failed:', error.response?.status, error.message);
      return [];
    }
  }

  async updateSeries(series: Partial<Series> & { id: number; [key: string]: any }): Promise<void> {
    await this.client.post('/api/Series/update', series);
    this.invalidateFilteredCache();
  }

  async getSeriesDetail(seriesId: number): Promise<SeriesDetail> {
    const [seriesRes, volumesRes] = await Promise.all([
      this.client.get(`/api/Series/${seriesId}`),
      this.client.get(`/api/Series/volumes?seriesId=${seriesId}`),
    ]);
    return { ...seriesRes.data, volumes: volumesRes.data };
  }

  async getChapter(chapterId: number): Promise<Chapter> {
    const response = await this.client.get(`/api/Chapter?chapterId=${chapterId}`);
    return response.data;
  }

  // ── Book (EPUB/PDF) reader ───────────────────────────────────────────────────

  async getBookInfo(chapterId: number): Promise<KavitaBookInfo> {
    // BookInfoDto: pages, chapterTitle, chapterNumber, seriesName, volumeNumber, isSpecial
    const response = await this.client.get(`/api/Book/${chapterId}/book-info`);
    return { ...response.data, chapterId };
  }

  async getBookPage(chapterId: number, page: number): Promise<string> {
    const url = `/api/Book/${chapterId}/book-page?page=${page}&apiKey=${this.apiKey}`;
    const response = await this.client.get(url, { responseType: 'text' });
    return response.data;
  }

  async getBookToc(chapterId: number): Promise<BookTocEntry[]> {
    try {
      const response = await this.client.get(`/api/Book/${chapterId}/chapters`);
      return Array.isArray(response.data) ? response.data : [];
    } catch {
      // Some Kavita versions return 500 on this endpoint
      // Return empty TOC so the reader can still load
      return [];
    }
  }

  async getChapterInfo(chapterId: number): Promise<ChapterInfo> {
    const response = await this.client.get(`/api/Reader/chapter-info?chapterId=${chapterId}`);
    if (__DEV__) {
      console.log(`[KavitaAPI] getChapterInfo() response status: ${response.status}`);
      console.log(`[KavitaAPI] getChapterInfo() response data:`, response.data);
    }
    // Kavita's chapter-info response does not include the chapterId itself — inject it.
    return {
      ...response.data,
      chapterId,
      pages: response.data.pages || response.data.pagesCount || 0,
      lastReadPage: response.data.lastReadPage ?? 0
    };
  }

  // ── Series Metadata ──────────────────────────────────────────────────────────

  async getSeriesMetadata(seriesId: number): Promise<SeriesMetadata | null> {
    try {
      const response = await this.client.get(`/api/Series/metadata?seriesId=${seriesId}`);
      return response.data;
    } catch {
      return null;
    }
  }

  async updateSeriesMetadata(metadata: SeriesMetadata): Promise<void> {
    await this.client.post('/api/Series/metadata', { seriesMetadata: metadata });
    this.invalidateFilteredCache();
  }

  // ── Collections ─────────────────────────────────────────────────────────────

  async getCollections(opts?: { throwOnError?: boolean }): Promise<Collection[]> {
    try {
      const response = await this.client.get('/api/Collection');
      return Array.isArray(response.data) ? response.data : [];
    } catch (e) {
      if (opts?.throwOnError) throw e;
      return [];
    }
  }

  async getSeriesForCollection(collectionId: number): Promise<Series[]> {
    const response = await this.client.get('/api/Series/series-by-collection', {
      params: { collectionId },
    });
    return Array.isArray(response.data) ? response.data : [];
  }

  async addSeriesToCollection(collectionId: number, seriesId: number): Promise<void> {
    await this.client.post('/api/Collection/update-for-series', {
      collectionTagId: collectionId,
      collectionTagTitle: '',
      seriesIds: [seriesId],
    });
    this.invalidateFilteredCache();
  }

  async removeSeriesFromCollection(collection: Collection, seriesId: number): Promise<void> {
    await this.client.post('/api/Collection/update-series', {
      tag: collection,
      seriesIdsToRemove: [seriesId],
    });
    this.invalidateFilteredCache();
  }

  // ── Metadata — genres & tags ─────────────────────────────────────────────────

  async getGenres(libraryId?: number, opts?: { throwOnError?: boolean }): Promise<Genre[]> {
    const endpoints = ['/api/Metadata/genres', '/api/metadata/genres'];
    let sawResponse = false;
    let lastData: Genre[] = [];
    for (const endpoint of endpoints) {
      // Try alternate param names
      for (const paramKey of ['libraryIds', 'libraryId'] as const) {
        try {
          const params = libraryId ? { [paramKey]: libraryId } : {};
          const response = await this.client.get(endpoint, { params });
          const data = this.extractArray(response.data);
          sawResponse = true;
          if (data.length > 0) return data;
          lastData = data;
        } catch {}
      }
    }
    if (!sawResponse && opts?.throwOnError) {
      throw new Error('All genre metadata endpoints failed');
    }
    return lastData;
  }

  async getTags(libraryId?: number, opts?: { throwOnError?: boolean }): Promise<Tag[]> {
    const endpoints = ['/api/Metadata/tags', '/api/metadata/tags'];
    let sawResponse = false;
    let lastData: Tag[] = [];
    for (const endpoint of endpoints) {
      // Try alternate param names
      for (const paramKey of ['libraryIds', 'libraryId'] as const) {
        try {
          const params = libraryId ? { [paramKey]: libraryId } : {};
          const response = await this.client.get(endpoint, { params });
          const data = this.extractArray(response.data);
          sawResponse = true;
          if (data.length > 0) return data;
          lastData = data;
        } catch {}
      }
    }
    if (!sawResponse && opts?.throwOnError) {
      throw new Error('All tag metadata endpoints failed');
    }
    return lastData;
  }

  async removeGenreFromAllSeries(genreId: number, onProgress?: (done: number, total: number) => void): Promise<void> {
    const allSeries = await this.getAllSeriesByGenre(genreId);
    for (let i = 0; i < allSeries.length; i++) {
      const meta = await this.getSeriesMetadata(allSeries[i].id);
      if (!meta) continue;
      const updated = { ...meta, genres: meta.genres.filter(g => g.id !== genreId) };
      await this.updateSeriesMetadata(updated);
      onProgress?.(i + 1, allSeries.length);
    }
  }

  async removeTagFromAllSeries(tagId: number, onProgress?: (done: number, total: number) => void): Promise<void> {
    const allSeries = await this.getAllSeriesByTag(tagId);
    for (let i = 0; i < allSeries.length; i++) {
      const meta = await this.getSeriesMetadata(allSeries[i].id);
      if (!meta) continue;
      const updated = { ...meta, tags: meta.tags.filter(t => t.id !== tagId) };
      await this.updateSeriesMetadata(updated);
      onProgress?.(i + 1, allSeries.length);
    }
  }

  /**
   * Rename a genre on every series that has it. Kavita matches genres by
   * title, not id — sending the old id with a new title creates a NEW genre,
   * so the entry is replaced with { id: 0, title: newTitle } and the emptied
   * old genre drops out of /api/Metadata/genres on its own.
   */
  async renameGenreEverywhere(genreId: number, newTitle: string, onProgress?: (done: number, total: number) => void): Promise<void> {
    await this.renameMetadataOnAllSeries('genres', KavitaAPI.FIELD_GENRES, [genreId], 'genres', genreId, newTitle, onProgress);
  }

  /** Same as renameGenreEverywhere but for tags. */
  async renameTagEverywhere(tagId: number, newTitle: string, onProgress?: (done: number, total: number) => void): Promise<void> {
    await this.renameMetadataOnAllSeries('tags', KavitaAPI.FIELD_TAGS, [tagId], 'tags', tagId, newTitle, onProgress);
  }

  private async renameMetadataOnAllSeries(
    metaKey: 'genres' | 'tags',
    field: number,
    ids: number[],
    legacyKey: 'genres' | 'tags',
    entityId: number,
    newTitle: string,
    onProgress?: (done: number, total: number) => void,
  ): Promise<void> {
    const allSeries = await this.getAllSeriesByMetadataIds(field, ids, legacyKey);
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    for (let i = 0; i < allSeries.length; i++) {
      const meta = await this.getSeriesMetadata(allSeries[i].id);
      if (!meta) continue;
      const items: { id: number; title: string }[] = (meta as any)[metaKey] ?? [];
      if (!items.some(item => item.id === entityId)) continue;
      const mapped = items.map(item =>
        item.id === entityId ? { id: 0, title: trimmed } : item
      );
      // Dedupe by title — a series may already carry the new name.
      const seen = new Set<string>();
      const deduped = mapped.filter(item => {
        const key = (item.title ?? '').toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      await this.updateSeriesMetadata({ ...meta, [metaKey]: deduped });
      onProgress?.(i + 1, allSeries.length);
    }
  }

  /** Fetch every series carrying a genre, across all pages. Throws if the API is unreachable. */
  private async getAllSeriesByGenre(genreId: number): Promise<Series[]> {
    return this.getAllSeriesByMetadataIds(KavitaAPI.FIELD_GENRES, [genreId], 'genres');
  }

  /** Fetch every series carrying a tag, across all pages. Throws if the API is unreachable. */
  private async getAllSeriesByTag(tagId: number): Promise<Series[]> {
    return this.getAllSeriesByMetadataIds(KavitaAPI.FIELD_TAGS, [tagId], 'tags');
  }

  private async getAllSeriesByMetadataIds(
    field: number,
    ids: number[],
    legacyKey?: 'tags' | 'genres',
  ): Promise<Series[]> {
    const pageSize = 200;
    const all: Series[] = [];
    for (let page = 0; ; page++) {
      const batch = await this.querySeriesByMetadataIds(field, ids, legacyKey, page, pageSize);
      if (batch === null) {
        throw new Error(`Could not query series by filter field ${field} — all Kavita endpoints failed`);
      }
      all.push(...batch);
      if (batch.length < pageSize) break;
    }
    return all;
  }

  async getSeriesByGenre(genreId: number, page = 0, pageSize = 30): Promise<Series[]> {
    const result = await this.querySeriesByMetadataIds(
      KavitaAPI.FIELD_GENRES, [genreId], 'genres', page, pageSize,
    );
    return result ?? [];
  }

  async getSeriesByTag(tagId: number, page = 0, pageSize = 30): Promise<Series[]> {
    const result = await this.querySeriesByMetadataIds(
      KavitaAPI.FIELD_TAGS, [tagId], 'tags', page, pageSize,
    );
    return result ?? [];
  }

  /**
   * Series filtered by writer/author id via the v2 Writers filter field.
   * No legacy fallback: the pre-v2 endpoint has no writers filter and
   * would return the unfiltered list.
   */
  async getSeriesByAuthor(authorId: number, page = 0, pageSize = 30): Promise<Series[]> {
    const result = await this.querySeriesByMetadataIds(
      KavitaAPI.FIELD_WRITERS, [authorId], undefined, page, pageSize,
    );
    return result ?? [];
  }

  // ── Multi-select filtering ────────────────────────────────────────────────

  /** One v2 statement per metadata type — comma-joined ids OR within the type. */
  private buildMetadataStatements(sel: SeriesFilterSelection): any[] {
    const statements: any[] = [];
    if (sel.genreIds?.length) {
      statements.push({ field: KavitaAPI.FIELD_GENRES, comparison: KavitaAPI.CMP_CONTAINS, value: sel.genreIds.join(',') });
    }
    if (sel.tagIds?.length) {
      statements.push({ field: KavitaAPI.FIELD_TAGS, comparison: KavitaAPI.CMP_CONTAINS, value: sel.tagIds.join(',') });
    }
    if (sel.authorIds?.length) {
      statements.push({ field: KavitaAPI.FIELD_WRITERS, comparison: KavitaAPI.CMP_CONTAINS, value: sel.authorIds.join(',') });
    }
    return statements;
  }

  /** Single page of v2-filtered series, or null when every endpoint failed. */
  private async querySeriesV2Page(statements: any[], page: number, pageSize: number): Promise<Series[] | null> {
    const body = {
      statements,
      combination: KavitaAPI.COMBO_AND,
      sortOptions: { sortField: KavitaAPI.SORT_NAME, isAscending: true },
      limitTo: 0,
    };
    for (const endpoint of KavitaAPI.SERIES_FILTER_V2_ENDPOINTS) {
      try {
        const res = await this.client.post(endpoint, body, {
          params: { pageNumber: page + 1, pageSize },
        });
        if (Array.isArray(res.data) || Array.isArray(res.data?.results)) {
          this.capturePaginationTotal(res.headers);
          return this.extractArray(res.data);
        }
      } catch { /* try next endpoint */ }
    }
    return null;
  }

  /** Every series matching the metadata statements, across all pages. */
  private async fetchAllSeriesV2(statements: any[]): Promise<Series[]> {
    const all: Series[] = [];
    const pageSize = 200;
    for (let page = 0; ; page++) {
      const batch = await this.querySeriesV2Page(statements, page, pageSize);
      if (batch === null) {
        throw new Error('All series filter endpoints failed');
      }
      all.push(...batch);
      if (batch.length < pageSize) break;
    }
    return all;
  }

  /**
   * Every series in every library. Uses the proven per-library endpoint
   * (getSeriesForLibrary) rather than getAllSeries — the all-libraries
   * endpoint shape is unreliable across Kavita versions and returned empty.
   * Note: getSeriesForLibrary caps at 1000 series per library.
   */
  private async fetchAllSeriesEverywhere(): Promise<Series[]> {
    const libraries = await this.getLibraries();
    const seen = new Set<number>();
    const all: Series[] = [];
    for (const lib of libraries) {
      try {
        const batch = await this.getSeriesForLibrary(lib.id, 0, 1000);
        for (const s of batch) {
          if (!seen.has(s.id)) {
            seen.add(s.id);
            all.push(s);
          }
        }
      } catch { /* skip unreachable library */ }
    }
    return all;
  }

  /**
   * Series filtered by any combination of library/collection/genre/tag/author
   * selections. Metadata filters run server-side via the v2 filter API;
   * library and collection scoping is applied client-side (the v2 API has no
   * library/collection field), so scoped queries fetch all candidates once and
   * slice the requested page locally.
   */
  async getSeriesFiltered(sel: SeriesFilterSelection, page = 0, pageSize = 30): Promise<Series[]> {
    const hasMeta = !!(sel.genreIds?.length || sel.tagIds?.length || sel.authorIds?.length);
    const hasScope = !!(sel.libraryIds?.length || sel.collectionIds?.length);

    // Unscoped: server-side pagination keeps this cheap.
    if (!hasScope) {
      if (!hasMeta) return this.getAllSeries(page, pageSize);
      const batch = await this.querySeriesV2Page(this.buildMetadataStatements(sel), page, pageSize);
      return batch ?? [];
    }

    const cacheKey = JSON.stringify(sel);
    let candidates: Series[];
    if (this.filteredCacheKey === cacheKey && this.filteredCache) {
      candidates = this.filteredCache;
    } else {
      if (hasMeta) {
        candidates = await this.fetchAllSeriesV2(this.buildMetadataStatements(sel));
      } else if (sel.libraryIds?.length) {
        // Library scope without metadata: per-library fetch is the proven path.
        const seen = new Set<number>();
        candidates = [];
        for (const libId of sel.libraryIds) {
          try {
            const batch = await this.getSeriesForLibrary(libId, 0, 1000);
            for (const s of batch) {
              if (!seen.has(s.id)) {
                seen.add(s.id);
                candidates.push(s);
              }
            }
          } catch { /* skip unreachable library */ }
        }
      } else {
        candidates = await this.fetchAllSeriesEverywhere();
      }

      if (sel.libraryIds?.length) {
        const libSet = new Set(sel.libraryIds);
        candidates = candidates.filter(s => libSet.has(s.libraryId));
      }

      if (sel.collectionIds?.length) {
        const allowed = new Set<number>();
        for (const cid of sel.collectionIds) {
          try {
            for (const s of await this.getSeriesForCollection(cid)) allowed.add(s.id);
          } catch { /* skip unreachable collection */ }
        }
        candidates = candidates.filter(s => allowed.has(s.id));
      }

      this.filteredCacheKey = cacheKey;
      this.filteredCache = candidates;
    }

    this.lastSeriesTotal = candidates.length;
    return candidates.slice(page * pageSize, (page + 1) * pageSize);
  }

  /** Remove a writer from the metadata of every series that has it. */
  async removeAuthorFromAllSeries(authorId: number, onProgress?: (done: number, total: number) => void): Promise<void> {
    const allSeries = await this.getAllSeriesByMetadataIds(KavitaAPI.FIELD_WRITERS, [authorId]);
    for (let i = 0; i < allSeries.length; i++) {
      const meta = await this.getSeriesMetadata(allSeries[i].id);
      if (!meta?.writers) continue;
      const updated = { ...meta, writers: meta.writers.filter(w => w.id !== authorId) };
      await this.updateSeriesMetadata(updated);
      onProgress?.(i + 1, allSeries.length);
    }
  }

  /** Add a writer to a series' metadata if not already present. */
  async addAuthorToSeries(seriesId: number, author: { id: number; title: string }): Promise<void> {
    const meta = await this.getSeriesMetadata(seriesId);
    if (!meta) return;
    const writers = meta.writers ?? [];
    if (writers.some(w => w.id === author.id || w.name.toLowerCase() === author.title.toLowerCase())) return;
    const updated = { ...meta, writers: [...writers, { id: author.id, name: author.title }] };
    await this.updateSeriesMetadata(updated);
  }

  async addGenreToSeries(seriesId: number, genre: { id: number; title: string }): Promise<void> {
    const meta = await this.getSeriesMetadata(seriesId);
    if (!meta) return;
    // Check if genre already exists
    if (meta.genres.some(g => g.id === genre.id || g.title.toLowerCase() === genre.title.toLowerCase())) return;
    const updated = { ...meta, genres: [...meta.genres, genre] };
    await this.updateSeriesMetadata(updated);
  }

  async addTagToSeries(seriesId: number, tag: { id: number; title: string }): Promise<void> {
    const meta = await this.getSeriesMetadata(seriesId);
    if (!meta) return;
    // Check if tag already exists
    if (meta.tags.some(t => t.id === tag.id || t.title.toLowerCase() === tag.title.toLowerCase())) return;
    const updated = { ...meta, tags: [...meta.tags, tag] };
    await this.updateSeriesMetadata(updated);
  }

  // ── Reading progress ─────────────────────────────────────────────────────────

  async getReadingProgress(chapterId: number): Promise<number> {
    try {
      const res = await this.client.get(`/api/Reader/get-progress?chapterId=${chapterId}`);
      return res.data?.pageNum ?? 0;
    } catch {
      return 0;
    }
  }

  async saveReadingProgress(chapter: any, page: number) {
    if (!chapter?.chapterId) return;
    try {
      const payload = {
        libraryId: parseInt(chapter.libraryId, 10),
        seriesId: parseInt(chapter.seriesId, 10),
        volumeId: parseInt(chapter.volumeId, 10),
        chapterId: parseInt(chapter.chapterId, 10),
        pageNum: parseInt(page.toString(), 10),
        isRead: false,
      };
      await this.client.post(`/api/Reader/progress?apiKey=${this.apiKey}`, payload);
    } catch (err: any) {
      console.error('Kavita Progress Sync Failed:', err.response?.status, err.response?.data || err.message);
    }
  }

  // ── File health ──────────────────────────────────────────────────────────────

  async scanLibrary(libraryId: number): Promise<void> {
    await this.client.post(`/api/Library/scan?libraryId=${libraryId}&force=true`);
  }

  async scanAllLibraries(): Promise<void> {
    await this.client.post('/api/Library/scan-all');
  }

  async analyzeFiles(): Promise<void> {
    await this.client.post('/api/Admin/analyze-files');
  }

  // ── Cover upload ─────────────────────────────────────────────────────────────

  async uploadSeriesCover(seriesId: number, base64DataUrl: string): Promise<void> {
    // Log upload details
    const format = base64DataUrl.match(/^data:image\/(\w+);/)?.[1] || 'png';
    const sizeKB = Math.round(base64DataUrl.length / 1024);
    console.log(`[KavitaAPI] Uploading cover for series ${seriesId}: format=${format}, size=${sizeKB}KB`);
    
    // Check series before upload
    let coverBefore: string | undefined;
    try {
      const seriesRes = await this.client.get(`/api/Series/${seriesId}`);
      coverBefore = seriesRes.data?.coverImage;
      console.log(`[KavitaAPI] Series ${seriesId} before upload: coverImage=${coverBefore || 'none'}`);
    } catch (e) {
      console.log(`[KavitaAPI] Could not get series before upload:`, e);
    }
    
    try {
      console.log(`[KavitaAPI] POST /api/Upload/series with JWT: ${this.jwtToken ? 'present' : 'missing'}`);
   
      // When fromBase64 is true, Kavita expects just the base64 data without the data URL prefix
      const base64Data = base64DataUrl.replace(/^data:image\/\w+;base64,/, '');

      // Send as JSON with fromBase64 flag - tells Kavita the URL is base64 data, not a remote URL
      // Based on Kavita source code: UploadFileDto has id, url, and fromBase64 fields
      const response = await this.client.post('/api/Upload/series', { 
        id: seriesId, 
        url: base64Data,
        fromBase64: true 
      });

      console.log(`[KavitaAPI] Cover upload response: ${response.status}`, JSON.stringify(response.data));
      
      // Wait a moment then check series after upload
      await new Promise(r => setTimeout(r, 500));
      
      // Try to trigger a library scan to process the new cover
      try {
        const seriesRes = await this.client.get(`/api/Series/${seriesId}`);
        const libraryId = seriesRes.data?.libraryId;
        if (libraryId) {
          console.log(`[KavitaAPI] Triggering library scan for library ${libraryId}...`);
          await this.scanLibrary(libraryId);
          console.log(`[KavitaAPI] Library scan triggered`);
          
          // Wait for scan to process
          await new Promise(r => setTimeout(r, 2000));
        }
      } catch (scanErr) {
        console.log(`[KavitaAPI] Library scan failed:`, scanErr);
      }

      try {
        const seriesRes = await this.client.get(`/api/Series/${seriesId}`);
        const coverAfter = seriesRes.data?.coverImage;
        console.log(`[KavitaAPI] Series ${seriesId} after upload: coverImage=${coverAfter || 'none'}`);
        
        // If coverImage changed, try to force a metadata refresh
        if (coverBefore !== coverAfter) {
          console.log(`[KavitaAPI] Cover image path changed, triggering series refresh...`);
          try {
            // Try to refresh the series by calling update with minimal data
            await this.client.post('/api/Series/update', { 
              id: seriesId, 
              name: seriesRes.data.name,
              localizedName: seriesRes.data.localizedName || seriesRes.data.name
            });
            console.log(`[KavitaAPI] Series refresh triggered`);
          } catch (refreshErr) {
            console.log(`[KavitaAPI] Series refresh failed:`, refreshErr);
          }
        }
      } catch (e) {
        console.log(`[KavitaAPI] Could not get series after upload:`, e);
      }
    } catch (e: any) {
      console.error(`[KavitaAPI] Cover upload error:`, {
        status: e?.response?.status,
        statusText: e?.response?.statusText,
        data: e?.response?.data,
        message: e?.message,
        url: e?.config?.url,
        hasJwt: !!this.jwtToken
      });
      const kavitaMsg = e?.response?.data?.title ?? e?.response?.data ?? e?.message ?? 'Unknown error';
      throw new Error(`Cover upload failed: ${kavitaMsg}`);
    }
  }

  async uploadSeriesCoverFromUrl(seriesId: number, imageUrl: string): Promise<void> {
    const response = await fetch('/cover-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seriesId, imageUrl, token: this.jwtToken, apiKey: this.apiKey }),
    });
    const json = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
    if (!json.ok && json.status !== 200) {
      const detail = json.body ? `Kavita ${json.status}: ${json.body}` : (json.error ?? `Upload failed (${response.status})`);
      throw new Error(detail);
    }
  }

  // ── Cover image URLs ─────────────────────────────────────────────────────────

  getSeriesCoverUrl(seriesId: number, bustCache?: boolean): string {
    // Image URLs must use apiKey param (JWT can't be passed in URL for img tags)
    const params = this.apiKey ? `&apiKey=${encodeURIComponent(this.apiKey)}` : '';
    const cacheBust = bustCache ? `&t=${Date.now()}` : '';
    const url = `${this.serverUrl}/api/image/series-cover?seriesId=${seriesId}${params}${cacheBust}`;
    return this.proxyOrigin ? proxyUrl(url) : url;
  }

  getChapterCoverUrl(chapterId: number): string {
    const params = this.apiKey ? `&apiKey=${encodeURIComponent(this.apiKey)}` : '';
    const url = `${this.serverUrl}/api/image/chapter-cover?chapterId=${chapterId}${params}`;
    return this.proxyOrigin ? proxyUrl(url) : url;
  }

  getVolumeCoverUrl(volumeId: number): string {
    const params = this.apiKey ? `&apiKey=${encodeURIComponent(this.apiKey)}` : '';
    const url = `${this.serverUrl}/api/image/volume-cover?volumeId=${volumeId}${params}`;
    return this.proxyOrigin ? proxyUrl(url) : url;
  }

  getLibraryCoverUrl(libraryId: number): string {
    const params = this.apiKey ? `&apiKey=${encodeURIComponent(this.apiKey)}` : '';
    const url = `${this.serverUrl}/api/image/library-cover?libraryId=${libraryId}${params}`;
    return this.proxyOrigin ? proxyUrl(url) : url;
  }

  getCollectionCoverUrl(collectionId: number): string {
    const params = this.apiKey ? `&apiKey=${encodeURIComponent(this.apiKey)}` : '';
    const url = `${this.serverUrl}/api/image/collection-cover?collectionTagId=${collectionId}${params}`;
    return this.proxyOrigin ? proxyUrl(url) : url;
  }

  // ── Reader URLs ──────────────────────────────────────────────────────────────

  getPdfReaderUrl(chapterId: number): string {
    const targetUrl = `${this.serverUrl}/api/Reader/pdf?chapterId=${chapterId}&apiKey=${this.apiKey}`;
    if (this.proxyOrigin) {
      return `${this.proxyOrigin}${encodeURIComponent(targetUrl)}`;
    }
    return targetUrl;
  }

  getEpubReaderUrl(chapterId: number): string {
    const targetUrl = `${this.serverUrl}/api/Reader/epub?chapterId=${chapterId}&apiKey=${this.apiKey}`;
    if (this.proxyOrigin) {
      return `${this.proxyOrigin}${encodeURIComponent(targetUrl)}`;
    }
    return targetUrl;
  }

  getPdfPageImageUrl(chapterId: number, page: number, format: number = 4): string {
    // Format: 0=Unknown, 1=Archive(CBZ), 2=Unknown, 3=Epub, 4=PDF
    // For CBZ (format 1), use chapterId parameter
    // For PDF (format 4), the endpoint might differ, but we use chapterId for consistency
    const param = format === 1 ? 'chapterId' : 'chapterId';
    const targetUrl = `${this.serverUrl}/api/Reader/image?${param}=${chapterId}&pageNum=${page}&apiKey=${this.apiKey}`;
    if (this.proxyOrigin) {
      return `${this.proxyOrigin}${encodeURIComponent(targetUrl)}`;
    }
    return targetUrl;
  }

  // ── Bookmarks ────────────────────────────────────────────────────────────────

  async bookmarkPage(chapterId: number, page: number, seriesId: number, volumeId: number) {
    try {
      await this.client.post('/api/Reader/bookmark', {
        chapterId, pageNum: page, seriesId, volumeId,
      });
    } catch (e) {
      console.error('Failed to bookmark page', e);
    }
  }

  // ── Recently read ────────────────────────────────────────────────────────────

  async getOnDeckSeries(pageNumber = 1, pageSize = 20) {
    try {
      // Notice this is a .post(), not a .get()
      const res = await this.client.post('/api/Series/on-deck', 
        {}, // Empty body (unless you are applying specific library filters)
        {
          params: {
            pageNumber,
            pageSize,
            libraryId: 0 // 0 means "all libraries"
          }
        }
      );
      return res.data; 
    } catch (error) {
      console.error('Failed to fetch On Deck series:', error);
      return [];
    }
  }

  // ── Search ───────────────────────────────────────────────────────────────────

  async search(query: string): Promise<any> {
    try {
      const cleaned = query.replace(/["""''`]/g, '').trim();
      const response = await this.client.get(
        `/api/Search/search?queryString=${encodeURIComponent(cleaned)}`
      );
      return response.data;
    } catch {
      return { series: [], collections: [], readingLists: [] };
    }
  }
}

// ─── Export Singleton ───────────────────────────────────────────────────────

export const kavitaAPI = new KavitaAPI();
