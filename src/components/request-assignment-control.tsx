
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type OfficerOption = {
  id: string;
  name: string | null;
  email: string | null;
};

type AssignedOfficer = OfficerOption;

export function RequestAssignmentControl({
  requestId,
  referenceNumber,
  assignedOfficerId,
  assignedOfficer,
  assignedOfficerUnavailable,
  officers,
}: {
  requestId: string;
  referenceNumber: string;
  assignedOfficerId: string | null;
  assignedOfficer: AssignedOfficer | null;
  assignedOfficerUnavailable: boolean;
  officers: OfficerOption[];
}) {
  const router = useRouter();

  const [selection, setSelection] = useState(() => ({
    sourceAssignedOfficerId: assignedOfficerId,
    selectedOfficerId: assignedOfficerId ?? "",
  }));

  // Synchronize local selection when the server-provided assignment changes.
  if (selection.sourceAssignedOfficerId !== assignedOfficerId) {
    setSelection({
      sourceAssignedOfficerId: assignedOfficerId,
      selectedOfficerId: assignedOfficerId ?? "",
    });
  }

  const selectedOfficerId = selection.selectedOfficerId;

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const hasChanged = selectedOfficerId !== (assignedOfficerId ?? "");

  async function saveAssignment() {
    setSaving(true);
    setMessage("");
    setError("");

    try {
      const response = await fetch(
        `/api/requests/${encodeURIComponent(requestId)}/assignment`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            assignedOfficerId: selectedOfficerId || null,
          }),
        },
      );

      const result = await response.json();

      if (!response.ok || !result.ok) {
        throw new Error(
          result.error?.message ?? "Unable to update assignment.",
        );
      }

      const savedOfficerId = result.data.assignedOfficerId ?? "";

      setSelection({
        sourceAssignedOfficerId: assignedOfficerId,
        selectedOfficerId: savedOfficerId,
      });

      setMessage(
        savedOfficerId
          ? "Dealing Officer assigned successfully."
          : "Request unassigned successfully.",
      );

      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while saving.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-label={`Assignment for ${referenceNumber}`}
      style={{
        marginTop: "16px",
        padding: "16px",
        border: "1px solid #d8e1eb",
        borderRadius: "10px",
      }}
    >
      <h3 style={{ margin: "0 0 10px", fontSize: "15px" }}>
        Dealing Officer Assignment
      </h3>

      <p style={{ margin: "0 0 10px" }}>
        Currently assigned:{" "}
        {assignedOfficerId
          ? `${
              assignedOfficer?.name ||
              assignedOfficer?.email ||
              assignedOfficerId
            }${
              assignedOfficerUnavailable
                ? " (inactive or no longer in this department)"
                : ""
            }`
          : "Unassigned"}
      </p>

      {officers.length === 0 ? (
        <p>
          No active Dealing Officers are available in this department.
          You can still unassign the current officer.
        </p>
      ) : null}

      <label
        htmlFor={`officer-${requestId}`}
        style={{ display: "block", marginBottom: "8px" }}
      >
        Select Dealing Officer
      </label>

      <select
        id={`officer-${requestId}`}
        value={selectedOfficerId}
        onChange={(event) => {
          setSelection((current) => ({
            ...current,
            selectedOfficerId: event.target.value,
          }));
          setMessage("");
          setError("");
        }}
        disabled={saving}
        style={{
          width: "100%",
          maxWidth: "420px",
          padding: "10px",
          border: "1px solid #cbd5e1",
          borderRadius: "6px",
        }}
      >
        <option value="">Unassigned</option>

        {assignedOfficerUnavailable && assignedOfficerId && (
          <option value={assignedOfficerId}>
            {assignedOfficer?.name ||
              assignedOfficer?.email ||
              assignedOfficerId}{" "}
            (unavailable)
          </option>
        )}

        {officers.map((officer) => (
          <option key={officer.id} value={officer.id}>
            {officer.name || officer.email || officer.id}
            {officer.email && officer.name
              ? ` (${officer.email})`
              : ""}
          </option>
        ))}
      </select>

      <div style={{ marginTop: "12px" }}>
        <button
          type="button"
          onClick={saveAssignment}
          disabled={saving || !hasChanged}
          style={{
            padding: "9px 16px",
            border: "none",
            borderRadius: "6px",
            background: hasChanged ? "#173b5e" : "#94a3b8",
            color: "#ffffff",
            cursor:
              saving || !hasChanged ? "not-allowed" : "pointer",
          }}
        >
          {saving ? "Saving..." : "Save Assignment"}
        </button>
      </div>

      {message && (
        <p role="status" style={{ color: "green", marginBottom: 0 }}>
          {message}
        </p>
      )}

      {error && (
        <p role="alert" style={{ color: "red", marginBottom: 0 }}>
          {error}
        </p>
      )}
    </section>
  );
}
