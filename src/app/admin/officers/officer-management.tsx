
"use client";

import { FormEvent, useEffect, useState } from "react";

type OfficerRole =
  | "APIO"
  | "DEALING_OFFICER"
  | "PIO"
  | "FIRST_APPELLATE_AUTHORITY"
  | "DEPARTMENT_ADMIN";

type Department = {
  id: string;
  name: string;
};

type Membership = {
  id: string;
  isActive: boolean;
  department: Department;
};

type Officer = {
  id: string;
  name: string | null;
  email: string | null;
  role: OfficerRole;
  isActive: boolean;
  memberships: Membership[];
};

const roles: { value: OfficerRole; label: string }[] = [
  { value: "APIO", label: "Assistant Public Information Officer" },
  { value: "DEALING_OFFICER", label: "Dealing Officer" },
  { value: "PIO", label: "Public Information Officer" },
  { value: "FIRST_APPELLATE_AUTHORITY", label: "First Appellate Authority" },
  { value: "DEPARTMENT_ADMIN", label: "Department Admin" },
];

const inputStyle = {
  width: "100%",
  padding: "0.75rem",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  marginTop: 6,
  fontSize: 14,
  boxSizing: "border-box" as const,
};

export default function OfficerManagement() {
  const [officers, setOfficers] = useState<Officer[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<OfficerRole>("DEALING_OFFICER");
  const [departmentId, setDepartmentId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function loadData() {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/admin/officers");
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to load officer information.");
      }

      setOfficers(data.officers);
      setDepartments(data.departments);

      if (data.departments.length > 0) {
        setDepartmentId((current: string) =>
          current || data.departments[0].id
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  async function createOfficer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/admin/officers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          password,
          role,
          departmentId,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to create officer.");
      }

      setMessage("Officer account created successfully.");
      setName("");
      setEmail("");
      setPassword("");
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function toggleAccount(officer: Officer) {
    const action = officer.isActive ? "deactivate" : "activate";

    if (!window.confirm(`Are you sure you want to ${action} this account?`)) {
      return;
    }

    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/admin/officers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: officer.id,
          isActive: !officer.isActive,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to update account.");
      }

      setMessage(data.message);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong.",
      );
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#f5f7f9",
        padding: "2.5rem 5vw",
        color: "#172b4d",
      }}
    >
      <div style={{ maxWidth: 1100, margin: "0 auto" }}>
        <p style={{ color: "#64748b", fontSize: 13 }}>ADMINISTRATION</p>
        <h1 style={{ fontSize: 30, marginBottom: 8 }}>Manage Officers</h1>
        <p style={{ color: "#64748b", marginBottom: 28 }}>
          Create officer login accounts and manage their access to departments.
        </p>

        {error && (
          <p role="alert" style={{ color: "#b91c1c", background: "#fee2e2", padding: 12, borderRadius: 8 }}>
            {error}
          </p>
        )}

        {message && (
          <p role="status" style={{ color: "#166534", background: "#dcfce7", padding: 12, borderRadius: 8 }}>
            {message}
          </p>
        )}

        <section
          style={{
            background: "#fff",
            border: "1px solid #e2e8f0",
            borderRadius: 12,
            padding: 24,
            marginBottom: 28,
          }}
        >
          <h2 style={{ fontSize: 20, marginTop: 0 }}>Create Officer Account</h2>

          {departments.length === 0 ? (
            <p style={{ color: "#b45309" }}>
              No departments are available. Add a department before creating an officer.
            </p>
          ) : (
            <form onSubmit={createOfficer}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 16 }}>
                <label>
                  Full name
                  <input
                    style={inputStyle}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    minLength={2}
                    maxLength={100}
                    required
                  />
                </label>

                <label>
                  Email address
                  <input
                    style={inputStyle}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    maxLength={150}
                    required
                  />
                </label>

                <label>
                  Initial password
                  <input
                    style={inputStyle}
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={8}
                    maxLength={72}
                    required
                  />
                  <small style={{ color: "#64748b" }}>
                    At least 8 characters, with uppercase, lowercase and a number.
                  </small>
                </label>

                <label>
                  Officer role
                  <select
                    style={inputStyle}
                    value={role}
                    onChange={(e) => setRole(e.target.value as OfficerRole)}
                  >
                    {roles.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Department
                  <select
                    style={inputStyle}
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    required
                  >
                    {departments.map((department) => (
                      <option key={department.id} value={department.id}>
                        {department.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <button
                type="submit"
                disabled={saving || !departmentId}
                style={{
                  marginTop: 20,
                  padding: "11px 20px",
                  border: 0,
                  borderRadius: 8,
                  background: "#17365d",
                  color: "#fff",
                  cursor: saving ? "wait" : "pointer",
                  opacity: saving || !departmentId ? 0.6 : 1,
                }}
              >
                {saving ? "Creating..." : "Create Officer"}
              </button>
            </form>
          )}
        </section>

        <section
          style={{
            background: "#fff",
            border: "1px solid #e2e8f0",
            borderRadius: 12,
            padding: 24,
          }}
        >
          <h2 style={{ fontSize: 20, marginTop: 0 }}>Officer Directory</h2>

          {loading ? (
            <p>Loading officers...</p>
          ) : officers.length === 0 ? (
            <p style={{ color: "#64748b" }}>No officer accounts found.</p>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              {officers.map((officer) => (
                <article
                  key={officer.id}
                  style={{
                    border: "1px solid #e2e8f0",
                    borderRadius: 9,
                    padding: 16,
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 14,
                  }}
                >
                  <div>
                    <strong>{officer.name || "Unnamed officer"}</strong>
                    <p style={{ margin: "5px 0", color: "#64748b" }}>
                      {officer.email}
                    </p>
                    <p style={{ margin: "5px 0", fontSize: 13 }}>
                      {roles.find((item) => item.value === officer.role)?.label}
                    </p>
                    <p style={{ margin: "5px 0", fontSize: 13, color: "#64748b" }}>
                      Departments:{" "}
                      {officer.memberships.length
                        ? officer.memberships
                            .map((membership) =>
                              `${membership.department.name}${membership.isActive ? "" : " (inactive)"}`,
                            )
                            .join(", ")
                        : "None"}
                    </p>
                    <span
                      style={{
                        fontSize: 12,
                        color: officer.isActive ? "#166534" : "#b91c1c",
                      }}
                    >
                      {officer.isActive ? "Active account" : "Inactive account"}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => void toggleAccount(officer)}
                    style={{
                      padding: "9px 14px",
                      border: "1px solid #cbd5e1",
                      borderRadius: 7,
                      background: "#fff",
                      cursor: "pointer",
                    }}
                  >
                    {officer.isActive ? "Deactivate" : "Activate"}
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
