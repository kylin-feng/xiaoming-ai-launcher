// 版本风味（flavor）：按运行时分离的四个独立版本共用一套代码，
// 由 webapp/.env 的 VITE_FLAVOR 决定品牌与默认行为；缺省 = 聚合版(all)。
export type FlavorId = 'all' | 'dsh' | 'pi' | 'hermes' | 'openclaw';

export interface Flavor {
  id: FlavorId;
  label: string;        // 文档标题 / 包名
  brand: string;        // 界面品牌名（侧栏/欢迎页）
  sub: string;          // 副标题
  emoji: string;        // 品牌图标
  defaultPick: string[];// 多智能体面板默认勾选
}

const FLAVORS: Record<string, Flavor> = {
  all: { id: 'all', label: '小鸣AI启动器', brand: '小鸣 AI 启动器', sub: 'AI 启动器', emoji: '⚡', defaultPick: ['pi', 'dsh', 'hermes', 'openclaw'] },
  dsh: { id: 'dsh', label: '小鸣AI启动器-DeepSeek版', brand: '小鸣 · DeepSeek Harness', sub: '一切皆插件', emoji: '🐋', defaultPick: ['dsh'] },
  pi: { id: 'pi', label: '小鸣AI启动器-Pi版', brand: '小鸣 · Pi Agent', sub: '极简编码内核', emoji: '🥧', defaultPick: ['pi'] },
  hermes: { id: 'hermes', label: '小鸣AI启动器-Hermes版', brand: '小鸣 · Hermes', sub: '自治代理', emoji: '☤', defaultPick: ['hermes'] },
  openclaw: { id: 'openclaw', label: '小鸣AI启动器-OpenClaw版', brand: '小鸣 · OpenClaw', sub: '个人助理平台', emoji: '🦞', defaultPick: ['openclaw'] },
};

export const FLAVOR: Flavor = FLAVORS[String(import.meta.env.VITE_FLAVOR || 'all')] || FLAVORS.all;
