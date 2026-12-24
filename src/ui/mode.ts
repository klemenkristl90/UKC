// Which build of the app this is. `admin` and `employee` are two separate single-file builds of the same code
// (npm run build:admin / build:employee); everything else (dev server, build:single) gets the full shell.
export type AppMode = 'admin' | 'employee' | 'perspective' | 'server' | 'full';

export function appMode(mode: string = import.meta.env.MODE): AppMode {
  return mode === 'admin' || mode === 'employee' || mode === 'server' ? mode : mode === 'perspective' || mode === 'perspective-demo' || mode === 'sim' ? 'perspective' : 'full';
}
