import { KavitaProvider } from '../KavitaProvider';
import { AudiobookshelfProvider } from '../AudiobookshelfProvider';
import { kavitaAPI } from '../kavitaAPI';
import { absAPI } from '../audiobookshelfAPI';

// Mocks are handled in jest.setup.js

describe('LibraryProviders', () => {
  describe('KavitaProvider', () => {
    let provider: KavitaProvider;

    beforeEach(() => {
      provider = new KavitaProvider();
      jest.clearAllMocks();
    });

    it('should fetch series detail correctly', async () => {
      (kavitaAPI.getSeriesDetail as jest.Mock).mockResolvedValue({
        id: 1,
        name: 'Test Series',
        volumes: []
      });
      (kavitaAPI.getSeriesMetadata as jest.Mock).mockResolvedValue({
        summary: 'Test Summary',
        genres: [{ id: 1, title: 'Sci-Fi' }],
        tags: [],
        writers: [{ name: 'Test Author' }]
      });

      const detail = await provider.getSeriesDetail(1);
      
      expect(detail.id).toBe(1);
      expect(detail.name).toBe('Test Series');
      expect(detail.authorName).toBe('Test Author');
      expect(detail.genres[0].title).toBe('Sci-Fi');
    });

    it('should upload cover from URL', async () => {
      await provider.updateSeriesCover(1, 'http://example.com/cover.jpg');
      expect(kavitaAPI.uploadSeriesCoverFromUrl).toHaveBeenCalledWith(1, 'http://example.com/cover.jpg');
    });

    it('should update only localizedName when title changes', async () => {
      (kavitaAPI.getSeriesDetail as jest.Mock).mockResolvedValue({
        id: 1,
        name: 'Original Name',
        localizedName: 'Original Name',
        libraryId: 1,
        volumes: []
      });
      (kavitaAPI.getSeriesMetadata as jest.Mock).mockResolvedValue({
        summary: 'Test Summary',
        genres: [{ id: 1, title: 'Sci-Fi' }],
        tags: [],
        writers: [{ name: 'Test Author' }]
      });

      await provider.updateSeriesMetadata({ id: 1, localizedName: 'New Title' });

      expect(kavitaAPI.updateSeries).toHaveBeenCalledWith({ id: 1, localizedName: 'New Title' });
      expect(kavitaAPI.updateSeriesMetadata).not.toHaveBeenCalled();
    });

    it('should not rename when the editor saves back the fallback name', async () => {
      (kavitaAPI.getSeriesDetail as jest.Mock).mockResolvedValue({
        id: 1,
        name: 'File Name',
        localizedName: '',
        libraryId: 1,
        volumes: []
      });
      (kavitaAPI.getSeriesMetadata as jest.Mock).mockResolvedValue({
        summary: 'Old',
        genres: [],
        tags: [],
        writers: []
      });

      await provider.updateSeriesMetadata({ id: 1, name: 'File Name', localizedName: 'File Name', summary: 'New' });

      expect(kavitaAPI.updateSeries).not.toHaveBeenCalled();
      expect(kavitaAPI.updateSeriesMetadata).toHaveBeenCalled();
    });

    it('should not call update endpoints when nothing changed', async () => {
      (kavitaAPI.getSeriesDetail as jest.Mock).mockResolvedValue({
        id: 1,
        name: 'Same Title',
        localizedName: 'Same Title',
        libraryId: 1,
        volumes: []
      });
      (kavitaAPI.getSeriesMetadata as jest.Mock).mockResolvedValue({
        summary: 'Same Summary',
        genres: [{ id: 1, title: 'Sci-Fi' }],
        tags: [],
        writers: [{ name: 'Same Author' }]
      });

      await provider.updateSeriesMetadata({ id: 1 });

      expect(kavitaAPI.updateSeries).not.toHaveBeenCalled();
      expect(kavitaAPI.updateSeriesMetadata).not.toHaveBeenCalled();
    });

    it('should update metadata when summary changes', async () => {
      (kavitaAPI.getSeriesDetail as jest.Mock).mockResolvedValue({
        id: 1,
        name: 'Title',
        localizedName: 'Title',
        libraryId: 1,
        volumes: []
      });
      (kavitaAPI.getSeriesMetadata as jest.Mock).mockResolvedValue({
        summary: 'Old Summary',
        genres: [{ id: 1, title: 'Sci-Fi' }],
        tags: [],
        writers: [{ name: 'Author' }]
      });

      await provider.updateSeriesMetadata({ id: 1, summary: 'New Summary' });

      expect(kavitaAPI.updateSeries).not.toHaveBeenCalled();
      expect(kavitaAPI.updateSeriesMetadata).toHaveBeenCalledWith(
        expect.objectContaining({ summary: 'New Summary' })
      );
    });
  });

  describe('AudiobookshelfProvider', () => {
    let provider: AudiobookshelfProvider;

    beforeEach(() => {
      provider = new AudiobookshelfProvider();
      jest.clearAllMocks();
    });

    it('should fetch series detail correctly', async () => {
      (absAPI.getLibraryItem as jest.Mock).mockResolvedValue({
        id: 'abs-1',
        media: {
          metadata: {
            title: 'Test Audiobook',
            authorName: 'Test Author',
            description: 'Test Summary'
          },
          duration: 1200
        }
      });

      const detail = await provider.getSeriesDetail('abs-1');
      
      expect(detail.id).toBe('abs-1');
      expect(detail.name).toBe('Test Audiobook');
      expect(detail.authorName).toBe('Test Author');
      expect(detail.totalDuration).toBe(1200);
    });

    it('should format duration correctly', async () => {
      (absAPI.getLibraryItem as jest.Mock).mockResolvedValue({
        id: 'abs-1',
        media: {
          metadata: { title: 'Test' },
          duration: 3661 // 1h 1m 1s
        }
      });

      const detail = await provider.getSeriesDetail('abs-1');
      expect(detail.durationFormatted).toBe('1:01:01');
    });
  });
});
