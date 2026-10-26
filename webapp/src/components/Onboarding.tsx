import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Sparkles, Settings, Bot, Zap, ArrowRight, X } from 'lucide-react';

const ONBOARD_KEY = 'xm.onboarded.v2';

const STEPS = [
  {
    icon: <Sparkles className="h-8 w-8 text-primary" />,
    title: '左侧选技能',
    desc: '点击一个技能激活它，对话就会按那个技能的执行手册来干活。搜一下"周报"试试。',
    tag: '技能面板',
  },
  {
    icon: <Zap className="h-8 w-8 text-primary" />,
    title: '@选技能 · /命令',
    desc: '输入框里打 @ 弹出技能选择器，打 / 弹出命令菜单。比点击更快。',
    tag: '输入框',
  },
  {
    icon: <Bot className="h-8 w-8 text-primary" />,
    title: '40 个工具听你调遣',
    desc: '搜文件库、生图、换脸、配音、转 PDF、定时任务、视觉测试…直接说就行，AI 自己选工具。',
    tag: '能力',
  },
  {
    icon: <Settings className="h-8 w-8 text-primary" />,
    title: '设置里装 AI 军团',
    desc: '点右上角 ⚙️ 打开设置，在「AI 启动器」一键安装 pi / DeepSeek Harness / Hermes / OpenClaw。',
    tag: '设置',
  },
];

export function shouldShowOnboarding(): boolean {
  try {
    return !localStorage.getItem(ONBOARD_KEY);
  } catch {
    return false;
  }
}

export function markOnboarded() {
  try {
    localStorage.setItem(ONBOARD_KEY, '1');
  } catch { /* ignore */ }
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="relative w-[440px] rounded-2xl border bg-card p-8 shadow-2xl">
        {/* 跳过 */}
        <button
          className="absolute right-4 top-4 text-muted-foreground hover:text-foreground"
          onClick={finish}
        >
          <X className="h-4 w-4" />
        </button>

        {/* 步骤指示器 */}
        <div className="mb-6 flex justify-center gap-1.5">
          {STEPS.map((_, i) => (
            <span
              key={i}
              className={cn(
                'h-1.5 rounded-full transition-all',
                i === step ? 'w-6 bg-primary' : 'w-1.5 bg-muted-foreground/30',
              )}
            />
          ))}
        </div>

        {/* 图标 */}
        <div className="mb-4 flex justify-center">{s.icon}</div>

        {/* 内容 */}
        <div className="text-center">
          <div className="mb-1 text-[11px] font-medium tracking-wide text-primary uppercase">{s.tag}</div>
          <h2 className="mb-2 text-xl font-bold">{s.title}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{s.desc}</p>
        </div>

        {/* 按钮 */}
        <div className="mt-8 flex items-center justify-between">
          {step > 0 ? (
            <Button variant="ghost" size="sm" onClick={() => setStep((v) => v - 1)}>
              上一步
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={finish}>
              跳过
            </Button>
            {isLast ? (
              <Button onClick={finish}>
                开始使用 <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            ) : (
              <Button onClick={() => setStep((v) => v + 1)}>
                下一步 <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
