export type SqlValue = string | number | null;

export interface Queries {
  rows(sql: string, parameters: readonly SqlValue[]): Promise<unknown[]>;
  write(sql: string, parameters: readonly SqlValue[]): Promise<number>;
}

export interface Database extends Queries {
  transaction<T>(work: (queries: Queries) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface DatabaseKind {
  schemes: string[];
  open(url: string): Promise<Database>;
}
