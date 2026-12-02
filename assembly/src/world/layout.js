// 遗物清单：每一件的位置、年代、归类建议与它承担的记忆。
// at 指向 world/anchors.js 解析出的锚点；phase 是它最早可被接触的整理阶段。
export const PERSON = {
  name: '周秀兰', born: 1943, died: 2026,
  husband: '陈有德', husbandDied: 2011,
  daughter: '陈静', daughterBorn: 1968, daughterLeft: 1994,
  factory: '国棉三厂',
};

export const CATEGORIES = [
  { id: 'keep', label: '留下', color: '#c8a06a' },
  { id: 'donate', label: '捐赠', color: '#7a9a86' },
  { id: 'recycle', label: '回收', color: '#8a8f9a' },
  { id: 'discard', label: '丢弃', color: '#9a6a5a' },
];

export const LAYOUT = [
  // ---------- 写字台（窗下）----------
  { id: 'mug-award', name: '搪瓷缸', kind: 'mug', opts: { mark: '奖' }, at: 'desk.top', off: [-0.4, 0, 0.06], cat: 'keep', year: 1978, phase: 1 },
  { id: 'book-tang', name: '翻开的诗集', kind: 'book', opts: { w: 0.13, h: 0.026, d: 0.19, color: '#6a5a3a' }, at: 'desk.top', off: [0.1, 0, -0.02], rot: [0, 0.3, 0], cat: 'keep', year: 1985, phase: 1, openBook: true },
  { id: 'glasses-read', name: '老花镜', kind: 'glasses', at: 'desk.top', off: [0.16, 0.02, 0.06], rot: [0, -0.5, 0], cat: 'keep', year: 1996, phase: 1, beat: 'b-eyes', reveal: '镜片右半边磨得更花' },
  { id: 'glass-water', name: '半杯水', kind: 'waterGlass', at: 'desk.top', off: [-0.14, 0, -0.12], cat: 'discard', year: 2026, phase: 1, beat: 'b-last' },
  { id: 'pillbox', name: '七日药盒', kind: 'pillbox', at: 'desk.top', off: [0.42, 0, -0.1], cat: 'discard', year: 2019, phase: 1, beat: 'b-write' },
  { id: 'radio', name: '电子管收音机', kind: 'radio', at: 'desk.top', off: [-0.42, 0, -0.13], cat: 'recycle', year: 1972, phase: 1, beat: 'b-radio' },
  { id: 'note-today', name: '今天的字条', kind: 'paper', opts: { text: '星期三 静要回来\n买 豆腐 盐', w: 0.13, d: 0.19, hand: 0.35, seed: 401 }, at: 'desk.top', off: [-0.02, 0, 0.14], rot: [0, 0.12, 0], cat: 'keep', year: 2026, phase: 1, beat: 'b-write' },

  // ---------- 写字台抽屉 ----------
  { id: 'magnifier', name: '放大镜', kind: 'magnifier', at: 'desk.d2', off: [-0.05, 0, 0], cat: 'keep', year: 1968, phase: 2, beat: 'b-work' },
  { id: 'qc-notebook', name: '质检记录本', kind: 'notebook', at: 'desk.d2', off: [0.04, 0, 0.01], rot: [0, 0.2, 0], cat: 'keep', year: 1983, phase: 2, beat: 'b-work' },
  { id: 'badge-factory', name: '厂出入证', kind: 'badge', at: 'desk.d1', off: [0, 0, 0], cat: 'keep', year: 1961, phase: 2, beat: 'b-work' },
  { id: 'letters-unsent', name: '没有寄出的信', kind: 'envelope', opts: { text: '静' }, at: 'desk.d0', off: [-0.04, 0, 0], cat: 'keep', year: 2021, phase: 2, beat: 'b-daughter', reveal: '四封信，四个年份，都没有写完' },

  // ---------- 五斗橱 ----------
  { id: 'thimble', name: '顶针', kind: 'thimble', at: 'dresser.d3', off: [0.09, 0.01, 0.04], cat: 'keep', year: 1965, phase: 2, beat: 'b-work' },
  { id: 'tape-measure', name: '软尺', kind: 'tape', at: 'dresser.d2', off: [-0.08, 0, 0], cat: 'keep', year: 1970, phase: 2, beat: 'b-work' },
  { id: 'photo-desk', name: '桌前相框', kind: 'photo', opts: { seed: 8, cracked: true }, at: 'dresser.top', off: [-0.32, 0, -0.08], rot: [0, 0.4, 0], cat: 'keep', year: 1994, phase: 1, beat: 'b-daughter' },
  { id: 'comb', name: '梳子', kind: 'comb', at: 'dresser.d0', off: [-0.06, 0, 0], rot: [0, 0.4, 0], cat: 'discard', year: 2005, phase: 2, beat: 'b-hair' },

  // ---------- 衣柜 ----------
  { id: 'shirt-his', name: '他的衬衫', kind: 'hanging', opts: { color: '#7a8290', seed: 421 }, at: 'wardrobe.hang', off: [-0.42, 0, 0], cat: 'keep', year: 2003, phase: 2, beat: 'b-husband' },
  { id: 'uniform-small', name: '改小的校服', kind: 'hanging', opts: { color: '#4a6a86', seed: 422, small: true }, at: 'wardrobe.hang', off: [-0.14, 0, 0], cat: 'keep', year: 1980, phase: 2, beat: 'b-daughter' },
  { id: 'key-brass', name: '黄铜钥匙', kind: 'key', at: 'wardrobe.d0', off: [0.0, 0.01, 0.06], cat: 'keep', year: 1975, phase: 2, beat: 'b-box', essential: true },
  { id: 'suitcase', name: '旧皮箱', kind: 'suitcase', at: 'wardrobe.top', off: [-0.3, 0, 0], cat: 'recycle', year: 1972, phase: 3 },
  { id: 'wooden-box', name: '上锁的木匣', kind: 'woodenBox', at: 'wardrobe.cabin', off: [0.0, 0, 0.02], cat: 'keep', year: 1968, phase: 2, container: true, locked: true, beat: 'b-box' },

  // ---------- 木匣内 ----------
  { id: 'cloth-tiger', name: '布老虎', kind: 'clothTiger', at: 'box.anchor', off: [-0.06, 0.0, 0.0], cat: 'keep', year: 1969, phase: 2, beat: 'b-tiger', hero: true, reveal: '脚底一块补丁，补丁上绣着一个"静"字' },
  { id: 'tickets', name: '末班车车票', kind: 'tickets', at: 'box.anchor', off: [0.07, 0.01, -0.05], rot: [0, 0.5, 0], cat: 'keep', year: 2023, phase: 2, beat: 'b-daughter' },
  { id: 'hair-lock', name: '一绺胎发', kind: 'hair', at: 'box.anchor', off: [0.06, 0.03, 0.05], cat: 'keep', year: 1968, phase: 2, beat: 'b-hair' },
  { id: 'note-unfinished', name: '没写完的便条', kind: 'paper', opts: { text: '静，你忙，\n不用', w: 0.11, d: 0.15, hand: 0.15, seed: 431 }, at: 'box.anchor', off: [0.0, 0.05, 0.02], cat: 'keep', year: 2025, phase: 2, beat: 'b-write', final: true },

  // ---------- 床头柜 ----------
  { id: 'cup-tea', name: '喝剩的茶', kind: 'cup', at: 'nightstand.top', off: [-0.09, 0, -0.02], cat: 'discard', year: 2026, phase: 1, beat: 'b-last' },
  { id: 'watch-his', name: '停住的手表', kind: 'watch', at: 'nightstand.d0', off: [0.08, 0.01, 0.02], cat: 'keep', year: 2011, phase: 2, beat: 'b-husband', reveal: '表针停在 10:47' },

  // ---------- 床 ----------
  { id: 'quilt', name: '叠好的被褥', kind: 'pillow', opts: { w: 0.62, h: 0.2, d: 0.4, color: '#a8555a' }, at: 'bed.top', off: [0, 0, 0.6], cat: 'donate', year: 1990, phase: 1, big: true },
  { id: 'pillow-her', name: '她的枕头', kind: 'pillow', opts: { w: 0.42, h: 0.13, d: 0.26, color: '#d8d0bc' }, at: 'bed.top', off: [0, 0, -0.72], cat: 'keep', year: 2020, phase: 1, beat: 'b-eyes' },
  { id: 'shoes-his', name: '他擦亮的皮鞋', kind: 'shoes', opts: { color: '#3a2a20', size: 0.27 }, at: 'bed.under', off: [0.18, 0, 0.62], cat: 'keep', year: 2011, phase: 3, beat: 'b-husband', hidden: true },
  { id: 'tin-box', name: '床底饼干盒', kind: 'tinBox', opts: { w: 0.26, h: 0.12, d: 0.18 }, at: 'bed.under', off: [-0.2, 0, -0.82], cat: 'recycle', year: 1984, phase: 3, hidden: true, container: true },
  { id: 'pliers', name: '老虎钳', kind: 'scissors', at: 'tin-box.anchor', off: [0, 0.005, 0], cat: 'keep', year: 2009, phase: 3, beat: 'b-husband', inside: 'tin-box' },
  { id: 'shoes-hers', name: '她的布鞋', kind: 'slippers', at: 'floor', off: [1.0, 0, 0.72], rot: [0, -0.5, 0], cat: 'donate', year: 2015, phase: 1 },

  // ---------- 书架 ----------
  { id: 'album', name: '相册', kind: 'album', at: 'shelf.L2', off: [0.18, 0, 0], rot: [0, 0.1, 0], cat: 'keep', year: 1979, phase: 1, beat: 'b-daughter' },
  { id: 'lamp-oil', name: '煤油灯', kind: 'lamp', at: 'shelf.L3', off: [-0.2, 0, 0], cat: 'keep', year: 1955, phase: 1, beat: 'b-work', reveal: '灯罩内壁熏黑——她曾对着灯光看布' },
  { id: 'medal', name: '奖章', kind: 'medal', at: 'shelf.L2', off: [-0.26, 0.01, 0.02], cat: 'keep', year: 1983, phase: 1, beat: 'b-work' },

  // ---------- 缝纫机与地面 ----------
  { id: 'sewing-kit', name: '针线笸箩', kind: 'sewingKit', at: 'sewing.top', off: [0.0, 0, 0.02], cat: 'keep', year: 1974, phase: 1, beat: 'b-daughter' },
  { id: 'bowl', name: '一只碗', kind: 'bowl', at: 'window.sill', off: [0.35, 1.005, 0.0], cat: 'discard', year: 2024, phase: 1, beat: 'b-last' },

  // ---------- 墙上（阶段三取下）----------
  { id: 'certificate', name: '奖状', kind: 'certificate', at: 'wall.north', off: [1.55, 1.62, 0.025], rot: [Math.PI / 2, 0, 0], cat: 'keep', year: 1983, phase: 3, beat: 'b-work', wallMount: true },
  { id: 'wall-clock', name: '停摆的挂钟', kind: 'wallClock', at: 'wall.west', off: [0.03, 2.02, -1.35], rot: [0, Math.PI / 2, 0], cat: 'keep', year: 1989, phase: 3, beat: 'b-husband', wallMount: true, reveal: '钟停在 10:47，和手表一样' },
  { id: 'chair-cover', name: '盖着布的椅子', kind: 'clothFold', opts: { w: 0.4, h: 0.5, d: 0.36, color: '#b8b0a0', seed: 451, layers: 2 }, at: 'chair.seat', off: [0, 0.02, 0], cat: 'discard', year: 2012, phase: 1, beat: 'b-husband' },
];

// 记忆节拍：全部相关物品被检查过之后触发一次。
export const BEATS = [
  { id: 'b-work', year: 1961, title: '三十二年', items: ['magnifier', 'qc-notebook', 'badge-factory'], sound: 'loom', line: '夜里她把布举到灯泡前，用放大镜一寸寸走。' },
  { id: 'b-husband', year: 2011, title: '10:47', items: ['watch-his', 'shirt-his', 'shoes-his'], sound: 'radio', line: '那年上午十点四十七分，他出门看病，没有回来。' },
  { id: 'b-daughter', year: 1994, title: '末班车', items: ['tickets', 'letters-unsent', 'uniform-small'], sound: 'train', line: '她每次都等到天黑才坐末班车回去，怕打扰她。' },
  { id: 'b-eyes', year: 2006, title: '右边磨得花', items: ['glasses-read', 'pillow-her'], sound: 'page', line: '她习惯朝右侧躺着看书，一只镜片先磨花了。' },
  { id: 'b-write', year: 2019, title: '写下来', items: ['note-today', 'pillbox', 'note-unfinished'], sound: 'pen', line: '从二〇一九年起，字条上的字一年比一年抖。' },
  { id: 'b-last', year: 2026, title: '那天早上', items: ['glass-water', 'cup-tea', 'bowl'], sound: 'clock', line: '水还剩一半，收音机还开着。' },
  { id: 'b-radio', year: 1998, title: '越剧', items: ['radio', 'medal'], sound: 'opera', line: '他爱听越剧，频道二十八年没换过。' },
  { id: 'b-hair', year: 1968, title: '胎发', items: ['hair-lock', 'comb'], sound: 'lullaby', line: '静出生那天剪的一绺头发，红绳扎着。' },
  { id: 'b-box', year: 1975, title: '锁着的匣子', items: ['key-brass', 'wooden-box'], sound: 'key', line: '钥匙藏在衣柜抽屉最里面的袜子底下。' },
  { id: 'b-tiger', year: 1969, title: '布老虎', items: ['cloth-tiger'], sound: 'tiger', line: '她一针一针缝的，耳朵破了三次，补了三次。' },
  { id: 'b-wall', year: 1994, title: '墙上的线', items: [], sound: 'pencil', line: '衣柜后面有一道一道铅笔线，最高一条写在 1994 年。', requiresMoved: 'wardrobe' },
];
