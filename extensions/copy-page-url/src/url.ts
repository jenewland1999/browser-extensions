export function pageUrl(url: string, includeQuery: boolean): string {
  if (includeQuery) {
    return url;
  }
  const query = url.indexOf("?");
  const fragment = url.indexOf("#");
  if (query < 0 || (fragment >= 0 && fragment < query)) {
    return url;
  }
  return url.slice(0, query) + (fragment < 0 ? "" : url.slice(fragment));
}
