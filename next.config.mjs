/** @type {import('next').NextConfig} */
const nextConfig = {
  /** Convex ships ESM; Next must transpile it (never pair with serverComponentsExternalPackages). */
  transpilePackages: ["convex"],
  experimental: {
    /** pdf.js is loaded client-only via PdfViewer.lazy. */
    serverComponentsExternalPackages: ["pdfjs-dist"],
  },
  webpack: (config, { dev }) => {
    config.resolve.alias.canvas = false;
    /*
     * In dev, disabling code splitting avoids occasional missing chunks (server vendor
     * maps for Convex, client CSS / runtime chunks) when Webpack emits a stale map.
     */
    if (dev) {
      config.optimization = {
        ...config.optimization,
        splitChunks: false,
      };
    }
    return config;
  },
};

export default nextConfig;
