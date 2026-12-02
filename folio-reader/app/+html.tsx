import React from 'react';
import { ScrollViewStyleReset } from 'expo-router/html';

/**
 * Custom HTML shell for web. The default white document background flashes
 * before the JS bundle loads — match the app's dark theme instead.
 */
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="theme-color" content="#0d0d12" />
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
