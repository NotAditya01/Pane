import type { NextConfig } from 'next';
const config: NextConfig = {
  serverExternalPackages: ['@stellar/stellar-sdk'],
  webpack(config) {
    config.resolve.extensionAlias = { '.js': ['.js', '.ts', '.tsx'] };
    return config;
  },
};
export default config;
