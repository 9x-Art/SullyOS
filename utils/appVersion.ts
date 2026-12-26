export const APP_VERSION = '1.0.4';

export function isNewerVersion(remote: string, current: string): boolean {
 const toNums = (v: string) => v.split('.').map(n => parseInt(n, 10) || 0);
 const r = toNums(remote);
 const c = toNums(current);

 for (let i = 0; i < Math.max(r.length, c.length); i++) {
 const rv = r[i] || 0;
 const cv = c[i] || 0;
 if (rv > cv) return true;
 if (rv < cv) return false;
 }
 return false;
}