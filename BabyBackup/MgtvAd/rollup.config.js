import commonjs from "@rollup/plugin-commonjs";
import json from "@rollup/plugin-json";
import { nodeResolve } from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";

export default commandLineArgs => {
  const isDev = !!commandLineArgs.configDev;
  // 北京时间 (UTC+8) 构建时间戳，方便确认 mgtvad.js 是不是最新构建
  const buildTime = new Date(Date.now() + 8 * 3600 * 1000)
    .toISOString()
    .replace("T", " ")
    .slice(0, 19);
  return {
    input: "src/response.js",
    output: {
      file: isDev ? "dist/mgtvad.dev.js" : "dist/mgtvad.js",
      format: "es",
      banner: `// 最新构建时间: ${buildTime} (UTC+8)\n/* 芒果TV去广告 - Rollup build */`
    },
    plugins: [
      json(),
      nodeResolve({ dedupe: ["@nsnanocat/util"] }),
      commonjs(),
      ...(isDev
        ? []
        : [
            terser({
              format: {
                // 只保留以「最新构建时间」或「芒果TV去广告」开头的 banner 注释
                comments: (_node, comment) => /最新构建时间|芒果TV去广告/.test(comment.value)
              }
            })
          ])
    ]
  };
};
