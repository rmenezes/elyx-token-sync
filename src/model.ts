import type { Naming } from "./naming.js";
export type Token = {
  studio?: {
    mode: "light" | "dark";
    path: string;
    set?: string;
    description?: string;
  };
  type: string;
  value: unknown;
};
export type Options = {
  source: string;
  output: string;
  rem?: number;
  naming?: Naming;
};

export function validateRem(rem: number) {
  if (!Number.isFinite(rem) || rem <= 0)
    throw Error("rem must be a positive number");
}

export type Mapping = {
  source: string;
  type: string;
  elyx: string;
  context: "base" | "appearance=dark" | "theme=editorGraph";
};
