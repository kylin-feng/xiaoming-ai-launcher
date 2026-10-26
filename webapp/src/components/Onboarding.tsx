import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Sparkles, Terminal, Settings, Zap, ArrowRight, X } from 'lucide-react';

const ONBOARD_KEY = 'xm.onboarded.v3';

const STEPS = [
  {
    icon: <Sparkles className="h-6 w-6" />,
    title: '技能面板',
    desc: '点击侧栏「技能」标签浏览 20+ 内置技能，或在输入框打 @ 即时搜索激活。',
    tag: '第 1 步',
  },
  {
    icon: <Terminal className="h-6 w-6" />,
    title: '@技能 · /命令',
    desc: '打 @ 弹出技能选择器，打 / 弹出命令菜单（清空/导出/重命名/记忆），都支持键盘导航。',
    tag: '第 2 步',
  },
  {
    icon: <Zap className="h-6 w-6" />,
    title: '40 个工具听你调遣',
    desc: '搜文件库、生图、换脸、配音、转 PDF、定时任务、视觉测试——直接说就行，AI 自己选工具。',
    tag: '第 3 步',
  },
  {
    icon: <Settings className="h-6 w-6" />,
    title: '设置与 AI 启动器',
    desc: '点右上角设置配置模型、管理密码库、一键安装 AI 运行时（pi / dsh / Hermes / OpenClaw）。',
    tag: '第 4 步',
  },
];

export function shouldShowOnboarding(): boolean {
  try { return !localStorage.getItem(ONBOARD_KEY); } catch { return false; }
}
export function markOnboarded() {
  try { localStorage.setItem(ONBOARD_KEY, '1'); } catch { /* */ }
}

export default function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const s = STEPS[step];
  const isLast = step === STEPS.length - 1;

  function finish() {
    markOnboarded();
    onDone();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px]">
      <div className="shadow-pop relative w-[420px] rounded-2xl border bg-background p-8">
        <button className="absolute right-4 top-4 text-muted-foreground/50 hover:text-foreground" onClick={finish}>
          <X className="h-4 w-4" />
        </button>

        {/* 进度指示器 */}
        <div className="mb-8 flex justify-center gap-1.5">
          {STEPS.map((_, i) => (
            <span key={i} className={cn(
              'h-1 rounded-full transition-all duration-300',
              i === step ? 'w-7 bg-primary' : i < step ? 'w-3 bg-primary/40' : 'w-3 bg-border',
            )} />
          ))}
        </div>

        {/* 图标 */}
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary via-primary to-primary/60 shadow-lg">
          <div className="text-primary-foreground">{s.icon}</div>
        </div>

        {/* 内容 */}
        <div className="text-center">
          <div className="mb-2 text-[11px] font-semibold tracking-widest text-primary">{s.tag}</div>
          <h2 className="mb-2.5 text-xl font-bold tracking-tight">{s.title}</h2>
          <p className="mx-auto max-w-xs text-sm leading-relaxed text-muted-foreground">{s.desc}</p>
        </div>

        {/* 按钮 */}
        <div className="mt-8 flex items-center justify-between">
          {step > 0 ? (
            <Button variant="ghost" size="sm" onClick={() => setStep((v) => v - 1)} className="text-xs">
              上一步
            </Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={finish} className="text-xs text-muted-foreground">
              跳过
            </Button>
            {isLast ? (
              <Button onClick={finish} className="gap-1.5 px-5">
                开始使用 <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <Button onClick={() => setStep((v) => v + 1)} className="gap-1.5 px-5">
                下一步 <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
