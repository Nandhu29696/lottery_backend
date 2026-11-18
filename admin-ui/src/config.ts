/** Settings the server puts into index.html (<meta>), with defaults for `npm run dev`. */
function meta(name: string): string | null {
  return document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? null;
}

const idle = Number(meta('chakra-idle-minutes'));

export const config = {
  /** Minutes without activity before the panel signs the user out (ADMIN_UI_IDLE_MINUTES). */
  idleMinutes: Number.isFinite(idle) && idle > 0 ? idle : 30,
};
