"use client";

// 家庭画像表单：新增房屋第 3 步和工作台右栏共用。只问生活习惯，不问宗教或民族。
import { useState } from "react";
import { T } from "./i18n";
import type { Household } from "@/lib/home/types";

type Translate = (k: keyof typeof T) => string;

const NUMBERS = [["people", "hhPeople", 20], ["guests", "hhGuests", 40], ["shoes", "hhShoes", 300]] as const;
const FLAGS = [["floorSeating", "hhFloor"], ["prayerSpace", "hhPrayer"], ["altar", "hhAltar"], ["heavyCooking", "hhCooking"]] as const;

export function HouseholdFields({ value, onChange, t, disabled }: { value: Household; onChange: (h: Household) => void; t: Translate; disabled?: boolean }) {
  return (
    <div className="household">
      <div className="household-numbers">
        {NUMBERS.map(([k, label, max]) => (
          <label key={k} className="field compact">
            <span className="muted small">{t(label)}</span>
            <input type="number" min={0} max={max} inputMode="numeric" disabled={disabled} value={value[k] ?? ""}
              onChange={(e) => {
                const v = e.target.value === "" ? undefined : Math.max(0, Math.min(max, Math.round(Number(e.target.value))));
                onChange({ ...value, [k]: v });
              }} />
          </label>
        ))}
      </div>
      <div className="household-flags">
        {FLAGS.map(([k, label]) => (
          <label key={k} className="check-row">
            <input type="checkbox" disabled={disabled} checked={!!value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.checked })} />
            <span>{t(label)}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** 工作台右栏：家庭画像，属于房屋，改了同屋所有方案都按它检查 */
export function HouseholdCard({ value, t, locked, onSave }: { value?: Household; t: Translate; locked: boolean; onSave: (h: Household) => Promise<boolean> }) {
  const [draft, setDraft] = useState<Household>(value ?? {});
  const [saved, setSaved] = useState(false);
  const key = JSON.stringify(value ?? {});
  const [base, setBase] = useState(key);
  if (base !== key) {
    // 智能体或其他方案改了画像：表单跟着更新
    setBase(key);
    setDraft(value ?? {});
  }
  const dirty = JSON.stringify(draft) !== key;
  return (
    <details className="soft-card household-card" open={!value || undefined}>
      <summary><h3 className="serif">{t("household")}</h3></summary>
      <p className="muted tiny">{t("householdHint")}</p>
      {!value && <p className="small muted">{t("hhEmpty")}</p>}
      <form onSubmit={async (e) => {
        e.preventDefault();
        // 清空的数字要显式删掉
        const body = Object.fromEntries(["people", "guests", "shoes", "floorSeating", "prayerSpace", "altar", "heavyCooking"].map((k) => [k, draft[k as keyof Household] ?? null]));
        if (await onSave(body as Household)) {
          setSaved(true);
          setTimeout(() => setSaved(false), 1500);
        }
      }}>
        <HouseholdFields value={draft} onChange={setDraft} t={t} disabled={locked} />
        <button className="btn-pill primary small" disabled={locked || !dirty}>{saved ? "✓" : t("hhSave")}</button>
      </form>
    </details>
  );
}
