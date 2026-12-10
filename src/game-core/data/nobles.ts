import { NobleTile, createEmptyGemCounts } from '../types';

function makeNoble(
  id: string,
  name: string,
  title: string,
  req: Partial<Record<'white' | 'blue' | 'green' | 'red' | 'black', number>>,
  crestVariant: number,
): NobleTile {
  return {
    id,
    name,
    title,
    points: 3,
    requirements: {
      ...createEmptyGemCounts(),
      ...req,
    },
    crestVariant,
  };
}

// 10 Official Splendor Nobles: 5 pairs of (4,4) + 5 triples of (3,3,3)
export const OFFICIAL_NOBLES: NobleTile[] = [
  makeNoble('noble-1', '伊莎贝拉一世', '卡斯蒂利亚女王', { black: 4, white: 4 }, 0),
  makeNoble('noble-2', '布列塔尼的安妮', '法兰西王后', { white: 4, blue: 4 }, 1),
  makeNoble('noble-3', '苏莱曼大帝', '奥斯曼苏丹', { blue: 4, green: 4 }, 2),
  makeNoble('noble-4', '玛丽·斯图亚特', '苏格兰女王', { green: 4, red: 4 }, 3),
  makeNoble('noble-5', '奥地利的伊丽莎白', '哈布斯堡公爵夫人', { red: 4, black: 4 }, 4),
  makeNoble('noble-6', '弗朗索瓦一世', '文艺复兴赞助人', { white: 3, blue: 3, green: 3 }, 5),
  makeNoble('noble-7', '马基雅维利', '佛罗伦萨外交官', { blue: 3, green: 3, red: 3 }, 6),
  makeNoble('noble-8', '凯瑟琳·美第奇', '美第奇家族领袖', { green: 3, red: 3, black: 3 }, 7),
  makeNoble('noble-9', '查理五世', '神圣罗马皇帝', { red: 3, black: 3, white: 3 }, 8),
  makeNoble('noble-10', '亨利八世', '都铎王朝君主', { black: 3, white: 3, blue: 3 }, 9),
];
