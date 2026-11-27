import { ScrollViewStyleReset } from 'expo-router/html';
import type { ReactNode } from 'react';

// This file is web-only and used to configure the root HTML for every
// web page during static rendering.
// The contents of this function only run in Node.js environments and
// do not have access to the DOM or browser APIs.
export default function Root({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content" />
        <meta name="theme-color" content="#FCEEE0" />
        <title>Dompet Bareng</title>

        {/*
          Disable body scrolling on web. This makes ScrollView components work closer to how they do on native.
          However, body scrolling is often nice to have for mobile web. If you want to enable it, remove this line.
        */}
        <ScrollViewStyleReset />

        {/* Raw CSS escape-hatch so the page never flashes white/black before the clay (cream) UI paints. */}
        <style dangerouslySetInnerHTML={{ __html: responsiveBackground }} />
      </head>
      <body>{children}</body>
    </html>
  );
}

const responsiveBackground = `
html, body {
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  background-color: #FCEEE0;
  -webkit-text-size-adjust: 100%;
  touch-action: manipulation;
}
#root {
  width: 100%;
  height: 100%;
  min-height: 100%;
  display: flex;
  flex-direction: column;
}
/* Prevent iOS Safari automatic zoom on focus */
input, textarea, select {
  font-size: 16px !important;
}
/* Clay focus ring: soft otter-fur halo instead of the browser's black outline. */
input:focus-visible, textarea:focus-visible {
  outline: 2px solid #E2A06B;
  outline-offset: 2px;
}`;
