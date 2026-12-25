/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    // The old address of the world. TS Labs and saved links may still use it.
    return [{ source: "/hifi", destination: "/walk", permanent: false }];
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.steamstatic.com", pathname: "/**" },
      {
        protocol: "https",
        hostname: "*.public.blob.vercel-storage.com",
        pathname: "/**",
      },
    ],
  },
};

export default nextConfig;
