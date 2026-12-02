"use client";

import { FormEvent, useState } from "react";

type Department = { id: string; name: string };
type RecordItem = {
  id: string;
  title: string;
  referenceNumber: string;
  category: string;
  documentType: string;
  isDemo: boolean;
};

const fieldLabelStyle = {
  display: "grid",
  gap: "0.4rem",
  color: "var(--ink)",
  fontSize: "0.86rem",
  fontWeight: 600,
} as const;

const fieldControlStyle = {
  width: "100%",
  minHeight: 42,
  padding: "0.6rem 0.75rem",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  background: "#fff",
  color: "var(--ink)",
  fontSize: "0.9rem",
  fontWeight: 400,
  boxSizing: "border-box" as const,
};

export function DepartmentRecordManager({
  departments,
  initialRecords,
  canManage,
}: {
  departments: Department[];
  initialRecords: RecordItem[];
  canManage: boolean;
}) {
  const [records, setRecords] = useState(initialRecords);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setError("");
    setIsSaving(true);
    try {
      const form = new FormData(event.currentTarget);
      const response = await fetch("/api/department-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          departmentId: String(form.get("departmentId")),
          title: String(form.get("title")),
          description: String(form.get("description")),
          category: String(form.get("category")),
          referenceNumber: String(form.get("referenceNumber")),
          documentType: String(form.get("documentType")),
          storageReference: String(form.get("storageReference") || ""),
          isDemo: form.get("isDemo") === "on",
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error?.message ?? "Unable to save the record.");
      setRecords((current) => [result.data, ...current]);
      setMessage("Departmental record saved.");
      event.currentTarget.reset();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save the record.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: "2rem" }}>
      {canManage && (
        <form onSubmit={handleSubmit} style={{ display: "grid", gap: "1rem", background: "#fff", border: "1px solid var(--line)", borderRadius: 10, padding: "1.4rem" }}>
          <h2 style={{ color: "var(--navy)", margin: 0, fontSize: "1.2rem", fontWeight: 700 }}>Add departmental record</h2>
          <label style={fieldLabelStyle}>
            Department
            <select name="departmentId" required disabled={departments.length === 0} style={fieldControlStyle}>
              {departments.length === 0 && <option value="">No departments available</option>}
              {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
            </select>
            {departments.length === 0 && <span role="status" style={{ color: "#8a4b00", fontSize: "0.82rem", fontWeight: 400 }}>No departments are configured for this account. Ask a platform administrator to initialize departments or assign your account to one.</span>}
          </label>
          <label style={fieldLabelStyle}>
            Title
            <input name="title" minLength={3} maxLength={200} required style={fieldControlStyle} />
          </label>
          <label style={fieldLabelStyle}>
            Description
            <textarea name="description" minLength={10} maxLength={5000} required rows={4} style={{ ...fieldControlStyle, minHeight: 96, resize: "vertical" }} />
          </label>
          <label style={fieldLabelStyle}>
            Category
            <input name="category" minLength={2} maxLength={100} required style={fieldControlStyle} />
          </label>
          <label style={fieldLabelStyle}>
            Reference number
            <input name="referenceNumber" minLength={3} maxLength={100} required style={fieldControlStyle} />
          </label>
          <label style={fieldLabelStyle}>
            Document type
            <input name="documentType" minLength={2} maxLength={100} required style={fieldControlStyle} />
          </label>
          <label style={fieldLabelStyle}>
            Secure storage/reference
            <input name="storageReference" maxLength={500} placeholder="Opaque storage key or document reference" style={fieldControlStyle} />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "0.55rem", color: "var(--ink)", fontSize: "0.88rem", fontWeight: 500, cursor: "pointer" }}>
            <input type="checkbox" name="isDemo" defaultChecked style={{ width: 16, height: 16, accentColor: "var(--navy)" }} />
            Fictional demonstration record
          </label>
          {error && <p role="alert" style={{ color: "#a52a2a", margin: 0 }}>{error}</p>}
          {message && <p role="status" style={{ color: "#2f6b4f", margin: 0 }}>{message}</p>}
          <button className="button button--navy" type="submit" disabled={isSaving} style={{ justifySelf: "start" }}>{isSaving ? "Saving..." : "Save record"}</button>
        </form>
      )}
      <section style={{ display: "grid", gap: "0.8rem" }}>
        {records.map((record) => (
          <article key={record.id} style={{ background: "#fff", border: "1px solid var(--line)", borderRadius: 10, padding: "1rem" }}>
            <strong style={{ color: "var(--navy)" }}>{record.title}</strong>
            <p style={{ margin: "0.35rem 0", color: "var(--muted)", fontSize: "0.85rem" }}>{record.referenceNumber} · {record.category} · {record.documentType}</p>
            {record.isDemo && <span style={{ color: "#8a6500", fontSize: "0.78rem", fontWeight: 700 }}>FICTIONAL DEMONSTRATION RECORD</span>}
          </article>
        ))}
      </section>
    </div>
  );
}
