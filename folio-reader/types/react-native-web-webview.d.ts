// Ambient declarations for packages without bundled types.
// NOTE: keep this file free of top-level imports/exports so `declare module`
// acts as an ambient module declaration rather than a module augmentation.

declare module 'react-native-web-webview' {
  import React from 'react';
  import { ViewProps } from 'react-native';

  export interface WebViewMessageEvent {
    nativeEvent: { data: string };
  }
  export interface WebViewErrorEvent {
    nativeEvent: { description?: string; code?: number; url?: string };
  }
  export interface WebViewProps extends ViewProps {
    source?: { html?: string; uri?: string };
    javaScriptEnabled?: boolean;
    scrollEnabled?: boolean;
    onMessage?: (event: WebViewMessageEvent) => void;
    onError?: (event: WebViewErrorEvent) => void;
    onLoad?: (event: any) => void;
    onLoadStart?: (event: any) => void;
    onLoadEnd?: (event: any) => void;
    injectedJavaScriptBeforeContentLoaded?: string;
    mixedContentMode?: string;
    originWhitelist?: string[];
    allowFileAccess?: boolean;
  }
  export class WebView extends React.Component<WebViewProps> {
    injectJavaScript(data: string): void;
  }
}
