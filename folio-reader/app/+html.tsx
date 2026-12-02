import React from 'react';
import { ScrollViewStyleReset } from 'expo-router/html';

/**
 * Custom HTML shell for web. The default white document background flashes
 * before the JS bundle loads — match the app's dark theme instead.
 *
 * We set the background color inline on <html> so the browser paints the
 * correct color before any <style> tags are parsed.
 */
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" style={{ backgroundColor: '#0d0d12' }}>
      <head>
        <meta charSet="utf-8" />
        <meta name="theme-color" content="#0d0d12" />
        <meta name="color-scheme" content="dark" />
        <ScrollViewStyleReset />
        <style
          dangerouslySetInnerHTML={{
            __html: 'html,body{background-color:#0d0d12;margin:0}',
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
