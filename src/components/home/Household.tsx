"use client";

// 家庭画像表单：新增房屋第 3 步和工作台右栏共用。
// 记家庭成员（年龄段、行动能力、住家帮佣、睡哪间房）、猫狗和生活习惯；不问姓名、宗教或民族。
import { useState } from "react";
import { T } from "./i18n";
import { HOUSEHOLD_TEMPLATES, applyTemplate } from "@/lib/home/members";
import { MEMBER_AGES, MOBILITY, type Household, type Lang, type Member } from "@/lib/home/types";

type Translate = (k: keyof typeof T) => string;
type RoomOption = { id: string; name: string };

const NUMBERS = [["guests", "hhGuests", 40], ["shoes", "hhShoes", 300], ["cats", "hhCats", 10], ["dogs", "hhDogs", 10]] as const;
const FLAGS = [["floorSeating", "hhFloor"], ["prayerSpace", "hhPrayer"], ["altar", "hhAltar"], ["heavyCooking", "hhCooking"]] as const;
const AGE_KEY = { infant: "ageInfant", child: "ageChild", teen: "ageTeen", adult: "ageAdult", senior: "ageSenior" } as const;
const MOB_KEY = { walker: "mobWalker", wheelchair: "mobWheelchair" } as const;

/** 只填过「常住人数」的旧画像：按成年人显示，改动后存成成员表 */
export const membersOf = (h: Household): Member[] => h.members ?? Array.from({ length: h.people ?? 0 }, (_, i) => ({ id: `m${i + 1}`, age: "adult" as const }));

export function HouseholdFields({ value, onChange, t, lang, disabled, rooms }: { value: Household; onChange: (h: Household) => void; t: Translate; lang: Lang; disabled?: boolean; rooms?: RoomOption[] }) {
  const members = membersOf(value);
  const setMembers = (next: Member[]) => onChange({ ...value, members: next, people: next.length || undefined });
  const edit = (i: number, patch: Partial<Member>) => {
    const next = members.map((m, k) => {
      if (k !== i) return m;
      const out: Member = { ...m, ...patch };
      for (const key of Object.keys(patch) as (keyof Member)[]) if (patch[key] === undefined) delete out[key];
      if (out.age !== "adult" && out.age !== "senior") delete out.helper;
      if (out.age === "infant") delete out.mobility;
      return out;
    });
    setMembers(next);
  };
  return (
    <div className="household">
      <div className="household-templates" role="group" aria-label={t("hhTemplates")}>
        <span className="muted tiny">{t("hhTemplates")}</span>
        {HOUSEHOLD_TEMPLATES.map((tpl) => (
          <button key={tpl.id} type="button" className="scope-chip" disabled={disabled} onClick={() => onChange(applyTemplate(value, tpl.id))}>{tpl.label[lang]}</button>
        ))}
      </div>

      <div className="household-members">
        <span className="muted small">{t("hhMembers")} · {members.length}</span>
        {members.map((m, i) => (
          <div key={m.id} className="member-row">
            <select aria-label={t("hhAge")} value={m.age} disabled={disabled} onChange={(e) => edit(i, { age: e.target.value as Member["age"] })}>
              {MEMBER_AGES.map((a) => <option key={a} value={a}>{t(AGE_KEY[a])}</option>)}
            </select>
            {m.age !== "infant" && (
              <select aria-label={t("hhMobility")} value={m.mobility ?? ""} disabled={disabled} onChange={(e) => edit(i, { mobility: (e.target.value || undefined) as Member["mobility"] })}>
                <option value="">{t("mobNone")}</option>
                {MOBILITY.map((x) => <option key={x} value={x}>{t(MOB_KEY[x])}</option>)}
              </select>
            )}
            {rooms && rooms.length > 0 && (
              <select aria-label={t("hhRoom")} value={m.roomId ?? ""} disabled={disabled} onChange={(e) => edit(i, { roomId: e.target.value || undefined })}>
                <option value="">{t("hhRoomAny")}</option>
                {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            )}
            {(m.age === "adult" || m.age === "senior") && (
              <label className="check-row tiny">
                <input type="checkbox" checked={!!m.helper} disabled={disabled} onChange={(e) => edit(i, { helper: e.target.checked || undefined })} />
                <span>{t("hhHelper")}</span>
              </label>
            )}
            <button type="button" className="member-remove" aria-label={t("hhRemove")} title={t("hhRemove")} disabled={disabled} onClick={() => setMembers(members.filter((_, k) => k !== i))}>×</button>
          </div>
        ))}
        <button type="button" className="btn-pill small" disabled={disabled || members.length >= 20}
          onClick={() => setMembers([...members, { id: `m${Date.now().toString(36)}`, age: "adult" }])}>+ {t("hhAddMember")}</button>
      </div>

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

const SAVED_KEYS = ["members", "people", "cats", "dogs", "guests", "shoes", "floorSeating", "prayerSpace", "altar", "heavyCooking"] as const;

/** 工作台右栏：家庭画像，属于房屋，改了同屋所有方案都按它检查 */
export function HouseholdCard({ value, t, lang, rooms, locked, onSave }: { value?: Household; t: Translate; lang: Lang; rooms?: RoomOption[]; locked: boolean; onSave: (h: Household) => Promise<boolean> }) {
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
        // 清空的字段要显式删掉
        const body = Object.fromEntries(SAVED_KEYS.map((k) => [k, draft[k] ?? null]));
        if (await onSave(body as Household)) {
          setSaved(true);
          setTimeout(() => setSaved(false), 1500);
        }
      }}>
        <HouseholdFields value={draft} onChange={setDraft} t={t} lang={lang} rooms={rooms} disabled={locked} />
        <button className="btn-pill primary small" disabled={locked || !dirty}>{saved ? "✓" : t("hhSave")}</button>
      </form>
    </details>
  );
}
