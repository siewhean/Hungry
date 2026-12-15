"use client";

/* eslint-disable @next/next/no-img-element */

import { useEffect, useState } from "react";
import { CheckCircle } from "lucide-react";
import { merchantMutationFetch } from "@/lib/merchantPortal/csrf";
import { parseMerchantPortalJson } from "@/lib/merchantPortal/fetch";
import {
  editedProfileFields,
  PROFILE_BUSINESS_TYPES,
  PROFILE_DAYS,
  profileFields,
  readProfileHours,
  type ProfileDay,
  type ProfileFields,
  type ProfileHours,
} from "@/lib/merchantPortal/profileForm";
import type { MerchantPortalOverview } from "@/lib/supabase/websiteData";
import styles from "../../console/console.module.css";

type ProfileResponse = Partial<MerchantPortalOverview> & { error?: string };
type ProfileState = {
  form: ProfileFields;
  original: ProfileFields;
  coverPhotoUrl?: string;
};

export default function MerchantProfilePage() {
  const [loaded, setLoaded] = useState<ProfileState | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [hoursDraft, setHoursDraft] = useState<ProfileHours | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/merchant/overview", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload = await parseMerchantPortalJson<ProfileResponse>(response);
        if (!response.ok || !payload?.outlet) {
          throw new Error(payload?.error ?? "Unable to load profile.");
        }
        if (!controller.signal.aborted) {
          const fields = profileFields(payload.outlet);
          setLoaded({ form: fields, original: fields, coverPhotoUrl: payload.outlet.coverPhotoUrl });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setMessage({ text: error instanceof Error ? error.message : "Unable to load profile.", error: true });
        }
      });

    return () => controller.abort();
  }, [loadAttempt]);

  if (!loaded) {
    return (
      <div>
        <h1>Business Profile</h1>
        {message ? (
          <>
            <p role="alert">{message.text}</p>
            <button className={styles.actionButton} onClick={() => {
              setMessage(null);
              setLoadAttempt((attempt) => attempt + 1);
            }}>Retry</button>
          </>
        ) : <p role="status">Loading profile…</p>}
      </div>
    );
  }

  const { form, original, coverPhotoUrl } = loaded;
  const storedHours = readProfileHours(form.operatingHours);
  const hours = hoursDraft ?? storedHours;
  const patch = editedProfileFields(original, form);
  if (hoursDraft) patch.operatingHours = JSON.stringify(hoursDraft);
  const isDirty = Object.keys(patch).length > 0;
  const hasInvalidHours = Boolean(hoursDraft && !readProfileHours(JSON.stringify(hoursDraft)));

  function update(key: keyof ProfileFields, value: string) {
    setLoaded((state) => state && { ...state, form: { ...state.form, [key]: value } });
  }

  function updateHours(day: ProfileDay, entry: ProfileHours[ProfileDay]) {
    const nextHours = { ...hours };
    if (entry) nextHours[day] = entry;
    else delete nextHours[day];
    setHoursDraft(nextHours);
  }

  async function handleSave() {
    if (!isDirty || hasInvalidHours || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const response = await merchantMutationFetch("/api/merchant/profile", {
        body: JSON.stringify(patch),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      const payload = await parseMerchantPortalJson<ProfileResponse>(response);
      if (!response.ok || !payload?.outlet) {
        throw new Error(payload?.error ?? "Unable to update profile.");
      }
      const fields = profileFields(payload.outlet);
      setLoaded({ form: fields, original: fields, coverPhotoUrl: payload.outlet.coverPhotoUrl });
      setHoursDraft(null);
      setMessage({ text: "Profile updated.", error: false });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "Unable to update profile.", error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className={styles.headerTitleArea}>
        <div>
          <h1>Business Profile</h1>
          <p>Update how your stall appears to customers on Hungry.</p>
        </div>
        <div style={{ display: "flex", gap: "var(--space-3)", alignItems: "center" }}>
          {isDirty && (
            <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-primary)", fontWeight: 700, fontFamily: "var(--font-mono)" }}>
              Unsaved changes
            </span>
          )}
          <button className={styles.actionButton} onClick={handleSave} disabled={saving || !isDirty || hasInvalidHours}>
            {saving ? "Saving…" : <><CheckCircle size={14} /> Save Profile</>}
          </button>
        </div>
      </div>

      {/* Cover photo */}
      <div className={styles.dashboardSectionCard}>
        <div className={styles.sectionHeaderRow}><h2>Cover Photo</h2></div>
        <div style={{ height: "180px", borderRadius: "var(--radius-lg)", overflow: "hidden", marginBottom: "var(--space-4)", position: "relative", background: "var(--color-bg-soft)" }}>
          {coverPhotoUrl ? (
            <img src={coverPhotoUrl} alt={`Cover photo for ${form.name}`} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          ) : <p style={{ padding: "var(--space-3)" }}>No cover photo.</p>}
        </div>
      </div>

      <fieldset disabled={saving} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        {/* Basic info */}
        <div className={styles.dashboardSectionCard}>
          <div className={styles.sectionHeaderRow}><h2>Basic Information</h2></div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-4)" }}>
            <div className={styles.formRow} style={{ gridColumn: "1 / -1" }}>
              <label htmlFor="merchant-profile-name" className={styles.formLabel}>Business Name</label>
              <input id="merchant-profile-name" className={styles.formInput} value={form.name} onChange={(e) => update("name", e.target.value)} />
            </div>
            <div className={styles.formRow} style={{ gridColumn: "1 / -1" }}>
              <label htmlFor="merchant-profile-description" className={styles.formLabel}>Description</label>
              <textarea id="merchant-profile-description" className={styles.formTextarea} value={form.description} onChange={(e) => update("description", e.target.value)} rows={4} />
            </div>
            <div className={styles.formRow}>
              <label htmlFor="merchant-profile-type" className={styles.formLabel}>Business Type</label>
              <select id="merchant-profile-type" className={styles.formSelect} value={form.businessType} onChange={(e) => update("businessType", e.target.value)}>
                <option value="" disabled>Select a business type</option>
                {form.businessType && !PROFILE_BUSINESS_TYPES.some(([value]) => value === form.businessType) && (
                  <option value={form.businessType}>{form.businessType}</option>
                )}
                {PROFILE_BUSINESS_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>
        </div>

        {/* Contact info */}
        <div className={styles.dashboardSectionCard}>
          <div className={styles.sectionHeaderRow}><h2>Contact</h2></div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-4)" }}>
            {([["phone", "Phone Number", "tel"], ["email", "Email", "email"]] as const).map(([key, label, type]) => (
              <div key={key} className={styles.formRow}>
                <label htmlFor={`merchant-profile-${key}`} className={styles.formLabel}>{label}</label>
                <input id={`merchant-profile-${key}`} type={type} className={styles.formInput} value={form[key]} onChange={(e) => update(key, e.target.value)} />
              </div>
            ))}
          </div>
        </div>

        {/* Operating hours */}
        <div className={styles.dashboardSectionCard}>
          <div className={styles.sectionHeaderRow}><h2>Operating Hours</h2></div>
          {!hours ? (
            <>
              <p>Current hours: {form.operatingHours}</p>
              <button className={styles.actionButtonSecondary} onClick={() => setHoursDraft({})}>
                Replace schedule
              </button>
            </>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
              {PROFILE_DAYS.map((day) => {
                const entry = hours[day];
                return (
                  <div key={day} style={{ display: "flex", alignItems: "center", gap: "var(--space-4)", flexWrap: "wrap" }}>
                    <label htmlFor={`merchant-hours-${day}`}>{day}</label>
                    <select
                      id={`merchant-hours-${day}`}
                      aria-label={`${day} opening status`}
                      className={styles.formSelect}
                      value={entry ? entry.open ? "open" : "closed" : ""}
                      onChange={(event) => {
                        const status = event.target.value;
                        updateHours(day, status ? { open: status === "open", from: "", to: "" } : undefined);
                      }}
                    >
                      <option value="">Unspecified</option>
                      <option value="open">Open</option>
                      <option value="closed">Closed</option>
                    </select>
                    {entry?.open && (
                      <>
                        <input aria-label={`${day} opens at`} type="time" className={styles.formInput} value={entry.from} onChange={(event) => updateHours(day, { ...entry, from: event.target.value })} />
                        <input aria-label={`${day} closes at`} type="time" className={styles.formInput} value={entry.to} onChange={(event) => updateHours(day, { ...entry, to: event.target.value })} />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {hasInvalidHours && <p role="status">Enter different opening and closing times for each open day.</p>}
          {hoursDraft && <button className={styles.actionButtonSecondary} onClick={() => setHoursDraft(null)}>Discard hours changes</button>}
        </div>
      </fieldset>

      {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
    </div>
  );
}
