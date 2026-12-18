import { execFileSync } from "node:child_process";
export function elyx(cwd: string, ...args: string[]) {
  try {
    return execFileSync("elyx", args, {
      cwd,
      encoding: "utf8",
      stdio: "pipe",
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & {
      stderr?: string;
      stdout?: string;
    };
    if (failure.code === "ENOENT")
      throw Error(
        "Elyx CLI missing. Install @elyx-design/cli and check your PATH.",
      );
    throw Error(
      "elyx " +
        args[0] +
        " failed: " +
        String(failure.stderr || failure.stdout || failure.message)
          .trim()
          .slice(0, 1500),
    );
  }
}
