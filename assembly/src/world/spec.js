// 房间尺寸与所有空间约定的唯一来源。单位：米。
// 家具模型一律以「宽沿局部 X、深沿局部 Z、正面朝 +Z」建立；facing 决定绕 Y 的旋转，
// fw/fd 是旋转之后在世界 XZ 上的占地尺寸，碰撞与搬运都用它。
// +Z 是南墙（开门那一面），-Z 是北墙（开窗那一面）。
export const ROOM = {
  w: 5.4, d: 4.5, h: 2.86,
  get x0() { return -this.w / 2; }, get x1() { return this.w / 2; },
  get z0() { return -this.d / 2; }, get z1() { return this.d / 2; },
};
export const WINDOW = { x: -0.9, sill: 0.98, w: 1.34, h: 1.36 };
export const DOOR = { x: 1.15, w: 0.86, h: 2.04 };
export const EYE = { stand: 1.56, crouch: 0.9 };
export const WALL_THICK = 0.12;

export const YAW = { south: 0, north: Math.PI, east: Math.PI / 2, west: -Math.PI / 2 };

// 5.4×4.5 的卧房。能推开的家具，移动方向的反侧必须留得下一个人的站位——
// 所以只有衣柜（沿西墙往南）、写字台（沿北墙往东）、椅子（往东）三件能动，
// 其余大件贴墙摆死，靠蹲下去够床底、掀开匣盖来交代痕迹。
export const FURNITURE_BOX = {
  wardrobe:   { x: -2.39, z: 0.42,   facing: 'east',  fw: 0.62, fd: 1.62, h: 2.14, moveDir: [0, 1], moveMax: 0.62, phase: 3 },
  sewing:     { x: 0.32,  z: 1.98,   facing: 'north', fw: 0.72, fd: 0.5,  h: 0.78, moveDir: [0, 0], moveMax: 0,    phase: 3 },
  desk:       { x: -0.9,  z: -1.915, facing: 'south', fw: 1.24, fd: 0.6,  h: 0.77, moveDir: [1, 0], moveMax: 0.5,  phase: 3 },
  chair:      { x: -0.1,  z: -1.45,  facing: 'north', fw: 0.44, fd: 0.44, h: 0.9,  moveDir: [1, 0], moveMax: 0.7,  phase: 1 },
  dresser:    { x: 1.0,   z: -1.955, facing: 'south', fw: 1.12, fd: 0.52, h: 0.96, moveDir: [0, 0], moveMax: 0,    phase: 3 },
  nightstand: { x: 1.28,  z: -0.45,  facing: 'west',  fw: 0.42, fd: 0.46, h: 0.62, moveDir: [0, 0], moveMax: 0,    phase: 3 },
  bed:        { x: 2.15,  z: 0.75,   facing: 'south', fw: 1.0,  fd: 2.0,  h: 0.56, moveDir: [0, 0], moveMax: 0,    phase: 3 },
  shelf:      { x: -1.3,  z: 2.1,    facing: 'north', fw: 0.9,  fd: 0.3,  h: 1.72, moveDir: [0, 0], moveMax: 0,    phase: 3 },
};

// 四个分类箱 2×2 摆在地毯北半，脚下留得通路
export const SORT_SPOTS = [
  { id: 'keep',    label: '留下', x: -0.62, z: 0.15 },
  { id: 'donate',  label: '捐赠', x: -0.15, z: 0.15 },
  { id: 'recycle', label: '回收', x: -0.62, z: 0.63 },
  { id: 'discard', label: '丢弃', x: -0.15, z: 0.63 },
];

export const RUG = { x: -0.4, z: 0.5, w: 2.4, d: 1.9 };
// 进门后正对房间（朝北），门在身后
export const SPAWN = { x: 1.15, z: 1.9, yaw: Math.PI };
