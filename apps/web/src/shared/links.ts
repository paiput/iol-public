export const insightsInstallUrl = 'https://insights-extension.iolx.tech/';

export const toriDownloadPath = '/descargas/tori-mac';
const publishedBuild = 'https://aacdsh8vgxeikvhk.public.blob.vercel-storage.com/Tori-macOS-arm64-0.1.0-beta.1.zip';

export function toriDownloadUrl() {
  const address = process.env.IOLX_PET_DOWNLOAD_URL;
  if (!address || !URL.canParse(address)) return publishedBuild;
  const url = new URL(address);
  return url.protocol === 'https:' && !url.username && !url.password ? url.href : publishedBuild;
}
