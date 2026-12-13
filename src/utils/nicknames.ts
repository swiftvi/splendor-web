export const RANDOM_NICKNAME_POOL = [
  '翡冷翠伯爵',
  '威尼斯船主',
  '红玉收藏家',
  '星芒切磨师',
  '鎏金典当行',
  '热那亚领航',
  '祖母绿勋爵',
  '布鲁日银匠',
  '蓝宝鉴赏家',
  '黑曜石匠人',
  '金杜卡商主',
  '托斯卡纳客',
  '阿玛菲行商',
  '圣马可商会',
  '美第奇门客',
  '安特卫普商',
  '宫廷珠宝师',
  '伦巴第掌柜',
  '锡耶纳画师',
  '帕尔马贵族',
  '米兰铸币官',
  '罗马星象师',
  '水晶航运长',
  '绯红丝绒客',
] as const;

export function pickRandomNickname(exclude: readonly string[] = []): string {
  const blocked = new Set(
    exclude.map((item) => item.trim().toLowerCase()).filter(Boolean),
  );
  const candidates = RANDOM_NICKNAME_POOL.filter(
    (name) => !blocked.has(name.toLowerCase()),
  );
  if (candidates.length > 0) {
    return candidates[Math.floor(Math.random() * candidates.length)];
  }
  const base =
    RANDOM_NICKNAME_POOL[
      Math.floor(Math.random() * RANDOM_NICKNAME_POOL.length)
    ];
  const suffix = Math.floor(10 + Math.random() * 89);
  return `${base}${suffix}`;
}
