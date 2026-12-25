import {
  MILESTONE_CATALOG,
  type CompanionMode,
  type CompanionState,
  type EarnedMilestone,
  type MilestoneDef,
} from './domain/companionEngine'

const MODES: { id: CompanionMode; label: string; desc: string }[] = [
  { id: 'standard', label: '标准', desc: '今日陪伴条 + 轻量微反馈 + 里程碑印记' },
  { id: 'minimal', label: '精简', desc: '仅保留今日陪伴条与里程碑印记' },
  { id: 'muted', label: '静音', desc: '完全静默，不展示陪伴提示与印记' },
]

export function ExLibrisModal({
  milestone,
  earned,
  onClose,
}: {
  milestone: MilestoneDef
  earned: EarnedMilestone
  onClose: () => void
}) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="备考里程碑藏书票"
      onClick={onClose}
    >
      <div className="exlibris-card" onClick={(e) => e.stopPropagation()}>
        <div className="exlibris-inner">
          <div className="exlibris-kicker">EX LIBRIS · 备考里程碑印记</div>
          <div className="exlibris-emoji" aria-hidden="true">
            {milestone.emoji}
          </div>
          <h3>「{milestone.sealTitle}」</h3>
          <p className="exlibris-sub">{milestone.subtitle}</p>
          <p className="exlibris-quote">{milestone.quote}</p>
          <div className="exlibris-stamp">{earned.statLabel}</div>
          <button className="primary" onClick={onClose}>
            收入纪念册
          </button>
        </div>
      </div>
    </div>
  )
}

export function SealsDrawer({
  state,
  onChangeMode,
  onClose,
}: {
  state: CompanionState
  onChangeMode: (mode: CompanionMode) => void
  onClose: () => void
}) {
  const earnedCount = Object.keys(state.earned).length
  const currentMeta = MODES.find((m) => m.id === state.mode) ?? MODES[0]
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="陪伴设置与纪念印记册"
      onClick={onClose}
    >
      <div className="seals-modal" onClick={(e) => e.stopPropagation()}>
        <div className="line">
          <h3>🌿 陪伴设置与纪念印记册</h3>
          <button onClick={onClose}>完成</button>
        </div>
        <p className="muted-note">互动频率档位（始终温和零焦虑，可随时静默）</p>
        <div className="tools">
          {MODES.map((m) => (
            <button
              key={m.id}
              aria-pressed={state.mode === m.id}
              onClick={() => onChangeMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="muted-note">{currentMeta.desc}</p>
        <div className="rule line">
          <strong>
            已收集印记 · {earnedCount} / {MILESTONE_CATALOG.length}
          </strong>
        </div>
        <div className="seals-list">
          {MILESTONE_CATALOG.map((def) => {
            const got = state.earned[def.id]
            return (
              <div
                key={def.id}
                className={'seal-item ' + (got ? 'earned' : '')}
              >
                <span className="seal-icon" aria-hidden="true">
                  {got ? def.emoji : '○'}
                </span>
                <div>
                  <strong>
                    「{def.sealTitle}」· {def.subtitle}
                  </strong>
                  <small>{got ? got.statLabel : def.quote}</small>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
