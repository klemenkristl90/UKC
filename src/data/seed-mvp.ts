// Extra demo rows for the hosted MVP (requests, pay rates ...). Filled in by the modules that own the tables.
type Rows = Record<string, any[]>;
export function extraDemoRows(_t: Rows, _ids: { admin: string; specialist: string; specializant: string }): Rows {
  return {};
}
