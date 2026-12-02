// 只给 scripts/export-glb.mjs 用：浏览器里裸 specifiers 不能直接 import，
// 借 vite 把官方 GLTFExporter 变成一个可请求的模块地址。游戏运行时不引用它。
export { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
