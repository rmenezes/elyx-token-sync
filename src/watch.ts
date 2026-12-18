import { watch } from "chokidar";
export function watchSource(
  source: string,
  rebuild: () => void,
  ready: () => void,
  fail: (error: unknown) => void,
) {
  const watcher = watch(source, { ignoreInitial: true, atomic: true });
  let timer: NodeJS.Timeout;
  function refresh() {
    try {
      rebuild();
    } catch (error) {
      fail(error);
    }
  }
  watcher
    .on("ready", () => {
      refresh();
      ready();
    })
    .on("all", (_, path) => {
      if (path.endsWith(".json")) {
        clearTimeout(timer);
        timer = setTimeout(refresh, 200);
      }
    })
    .on("error", (error) => {
      fail(error);
      process.exitCode = 2;
      void watcher.close();
    });
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => {
      clearTimeout(timer);
      void watcher.close();
    });
}
