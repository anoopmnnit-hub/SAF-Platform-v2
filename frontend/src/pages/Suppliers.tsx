import { useEffect, useState } from "react";
import {
    Supplier, createSupplier, updateSupplier, getComplianceOverview, ComplianceOverview,
    SupplierCertificate, getSupplierCertificates, addSupplierCertificate,
    SupplierVolume, getSupplierVolumes, addSupplierVolume, updateSupplierVolume, getSupplier
} from "../api";
import SmartDateInput from "../components/SmartDateInput";

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function fmt(iso: string | null | undefined): string {
    if (!iso) return "-";
    const [y, m, d] = iso.split("-");
    const mo = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    return `${d}-${mo[parseInt(m,10)-1]}-${y}`;
}

const CERT_TYPES = ["ISCC EU","RSB","ISCC CORSIA","CORSIA","ISCC Plus","REDcert EU"];

const BLANK_SUPPLIER: Partial<Supplier> = {
    SupplierID: "", SupplierName: "", Country: "", ContactPerson: "", Email: "", Phone: "", Status: "Active"
};
const BLANK_CERT = { certificate_type: "ISCC EU", certificate_number: "", issued_date: "", valid_from: "", valid_until: "" };

// ─────────────────────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────────────────────
export default function Suppliers() {
    // views: "dashboard" | "detail" | "onboarding"
    const [view, setView] = useState<"dashboard"|"detail"|"onboarding">("dashboard");

    // data
    const [overview, setOverview] = useState<ComplianceOverview[]>([]);
    const [selected, setSelected] = useState<Supplier | null>(null);
    const [certs, setCerts] = useState<SupplierCertificate[]>([]);
    const [vols, setVols] = useState<SupplierVolume[]>([]);

    // forms
    const [supplierForm, setSupplierForm] = useState<Partial<Supplier>>(BLANK_SUPPLIER);
    const [editingSupplier, setEditingSupplier] = useState(false);  // inline edit in detail view
    const [certForm, setCertForm] = useState(BLANK_CERT);
    const [showCertModal, setShowCertModal] = useState(false);
    const [onboardStep, setOnboardStep] = useState(1);
    const [planRows, setPlanRows] = useState([
        { year: new Date().getFullYear(), planned: "", factor: "1.25" },
        { year: new Date().getFullYear() + 1, planned: "", factor: "1.25" }
    ]);

    // editing a single volume row inline
    const [editVolId, setEditVolId] = useState<number|null>(null);
    const [editVolValues, setEditVolValues] = useState<{planned: string, actual: string, factor: string}>({
        planned:"", actual:"", factor:"1.25"
    });
    // inline add-new-row form in the detail view
    const [showAddRow, setShowAddRow] = useState(false);
    const [newVolValues, setNewVolValues] = useState<{year: string, planned: string, factor: string}>({
        year: String(new Date().getFullYear()), planned: "", factor: "1.25"
    });

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string|null>(null);

    const currentYear = new Date().getFullYear();

    // ── Load dashboard ─────────────────────────────────────────────────────
    useEffect(() => { loadOverview(); }, []);

    async function loadOverview() {
        setLoading(true); setError(null);
        try { setOverview(await getComplianceOverview()); }
        catch (e: any) { setError(e.message); }
        finally { setLoading(false); }
    }

    // ── Open detail panel ─────────────────────────────────────────────────
    async function openDetail(id: string) {
        setLoading(true); setError(null);
        try {
            const [s, c, v] = await Promise.all([
                getSupplier(id), getSupplierCertificates(id), getSupplierVolumes(id)
            ]);
            setSelected(s); setCerts(c); setVols(v);
            setEditingSupplier(false);
            setSupplierForm({ ...s }); // pre-fill edit form
            setView("detail");
        } catch (e: any) { setError(e.message); }
        finally { setLoading(false); }
    }

    // ── Save onboarding ────────────────────────────────────────────────────
    async function saveOnboarding() {
        if (!supplierForm.SupplierID || !supplierForm.SupplierName) {
            alert("Supplier ID and Name are required.");
            return;
        }
        setLoading(true);
        try {
            const created = await createSupplier(supplierForm as Supplier);

            if (certForm.certificate_number) {
                await addSupplierCertificate(created.SupplierID, {
                    supplier_id: created.SupplierID,
                    certificate_type: certForm.certificate_type,
                    certificate_number: certForm.certificate_number,
                    issued_date: certForm.issued_date || undefined,
                    valid_from: certForm.valid_from || undefined,
                    valid_until: certForm.valid_until || undefined,
                } as any);
            }

            for (const row of planRows) {
                if (row.planned) {
                    const factorVal = parseFloat(row.factor);
                    await addSupplierVolume(created.SupplierID, {
                        supplier_id: created.SupplierID,
                        year: row.year,
                        planned_volume_tons: Number(row.planned),
                        conversion_factor: isNaN(factorVal) ? 1.25 : factorVal,
                        conversion_factor_unit: "m3/mt",
                    } as any);
                }
            }

            await loadOverview();
            setView("dashboard");
            resetForms();
        } catch (e: any) { alert("Save failed: " + e.message); }
        finally { setLoading(false); }
    }

    // ── Update existing supplier info ─────────────────────────────────────
    async function saveSupplierEdit() {
        if (!selected) return;
        setLoading(true);
        try {
            const payload = { ...supplierForm };
            if (typeof payload.ConversionFactor === 'string') {
                payload.ConversionFactor = parseFloat(payload.ConversionFactor) || null;
            }
            const updated = await updateSupplier(selected.SupplierID, payload as Supplier);
            setSelected(updated);
            setEditingSupplier(false);
            loadOverview();
        } catch (e: any) { alert("Update failed: " + e.message); }
        finally { setLoading(false); }
    }

    // ── Add certificate from detail modal ─────────────────────────────────
    async function saveCert() {
        if (!selected) return;
        if (!certForm.certificate_number) { alert("Certificate number is required."); return; }
        setLoading(true);
        try {
            await addSupplierCertificate(selected.SupplierID, {
                supplier_id: selected.SupplierID,
                certificate_type: certForm.certificate_type,
                certificate_number: certForm.certificate_number,
                issued_date: certForm.issued_date || undefined,
                valid_from: certForm.valid_from || undefined,
                valid_until: certForm.valid_until || undefined,
            } as any);
            setCerts(await getSupplierCertificates(selected.SupplierID));
            setShowCertModal(false);
            setCertForm(BLANK_CERT);
            loadOverview();
        } catch (e: any) { alert("Save cert failed: " + e.message); }
        finally { setLoading(false); }
    }

    // ── Save inline volume edit ────────────────────────────────────────────
    async function saveVolEdit(vol: SupplierVolume) {
        if (!selected) return;
        setLoading(true);
        try {
            const factorVal = parseFloat(editVolValues.factor);
            await updateSupplierVolume(selected.SupplierID, vol.id, {
                planned_volume_tons: editVolValues.planned !== "" ? Number(editVolValues.planned) : vol.planned_volume_tons,
                actual_volume_tons: editVolValues.actual !== "" ? Number(editVolValues.actual) : vol.actual_volume_tons,
                conversion_factor: isNaN(factorVal) ? (vol.conversion_factor ?? 1.25) : factorVal,
                conversion_factor_unit: "m3/mt",
            } as any);
            setVols(await getSupplierVolumes(selected.SupplierID));
            setEditVolId(null);
            loadOverview();
        } catch (e: any) { alert("Update volume failed: " + e.message); }
        finally { setLoading(false); }
    }

    // ── Add volume row from detail view ───────────────────────────────────
    async function addVolRow() {
        if (!selected) return;
        const year = parseInt(newVolValues.year);
        const planned = parseFloat(newVolValues.planned);
        const factor = parseFloat(newVolValues.factor) || 1.25;
        if (!year || isNaN(planned) || planned <= 0) {
            alert("Please enter a valid year and planned volume.");
            return;
        }
        setLoading(true);
        try {
            await addSupplierVolume(selected.SupplierID, {
                supplier_id: selected.SupplierID, year, planned_volume_tons: planned,
                conversion_factor: factor, conversion_factor_unit: "m3/mt",
            } as any);
            setVols(await getSupplierVolumes(selected.SupplierID));
            setShowAddRow(false);
            setNewVolValues({ year: String(year + 1), planned: "", factor: String(factor) });
            loadOverview();
        } catch (e: any) { alert("Failed: " + e.message); }
        finally { setLoading(false); }
    }

    function resetForms() {
        setSupplierForm(BLANK_SUPPLIER); setCertForm(BLANK_CERT); setOnboardStep(1);
        setPlanRows([{ year: currentYear, planned: "", factor: "1.25" }, { year: currentYear+1, planned: "", factor: "1.25" }]);
    }

    const expiring = overview.filter(o => o.CertStatus.includes("Soon")).length;
    const expired = overview.filter(o => o.CertStatus.includes("Expired")).length;

    // ╔════════════════════════════════════════════════════════════════════════╗
    // ║  RENDER                                                                ║
    // ╚════════════════════════════════════════════════════════════════════════╝
    return (
        <div style={{ padding: 24, paddingBottom: 80 }}>

            {/* ── Page Header ──────────────────────────────────────────────── */}
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:24 }}>
                <div>
                    <h1 style={{ fontSize:24, fontWeight:700, color:"#111827", margin:0 }}>Supplier Compliance</h1>
                    <p style={{ color:"#6b7280", marginTop:4, marginBottom:0 }}>Certification tracking and volume planning</p>
                </div>
                <div style={{ display:"flex", gap:12 }}>
                    {view !== "dashboard" && (
                        <button className="btn btn-secondary" onClick={() => { setView("dashboard"); loadOverview(); }}>
                            ← Dashboard
                        </button>
                    )}
                    {view === "dashboard" && (
                        <button className="btn btn-primary" onClick={() => { resetForms(); setView("onboarding"); }}>
                            + Add Supplier
                        </button>
                    )}
                    {view === "detail" && selected && (
                        <>
                            {editingSupplier ? (
                                <>
                                    <button className="btn btn-primary" disabled={loading} onClick={saveSupplierEdit}>Save Changes</button>
                                    <button className="btn btn-secondary" onClick={() => { setEditingSupplier(false); setSupplierForm({...selected}); }}>Cancel</button>
                                </>
                            ) : (
                                <button className="btn btn-secondary" onClick={() => setEditingSupplier(true)}>✏️ Edit Supplier</button>
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* ── Alerts ───────────────────────────────────────────────────── */}
            {view === "dashboard" && (expired > 0 || expiring > 0) && (
                <div style={{ display:"flex", gap:16, marginBottom:24 }}>
                    {expired > 0 && <AlertCard variant="danger" icon="🔴" title={`${expired} Supplier(s) with Expired Certificate`} text="Critical — these suppliers are currently uncertified." />}
                    {expiring > 0 && <AlertCard variant="warning" icon="🟡" title={`${expiring} Expiring within 90 days`} text="Action required — request updated certificates." />}
                </div>
            )}

            {/* ── Error bar ────────────────────────────────────────────────── */}
            {error && <div style={{ background:"#fef2f2", border:"1px solid #fecaca", color:"#b91c1c", padding:"12px 16px", borderRadius:8, marginBottom:16 }}>{error}</div>}

            {/* ══════════════════════════════════════════════════════════════ */}
            {/* DASHBOARD VIEW                                                  */}
            {/* ══════════════════════════════════════════════════════════════ */}
            {view === "dashboard" && (
                <div style={{ background:"#fff", border:"1px solid #e5e7eb", borderRadius:12, overflow:"hidden" }}>
                    <table style={{ width:"100%", borderCollapse:"collapse" }}>
                        <thead>
                            <tr style={{ background:"#f9fafb", borderBottom:"1px solid #e5e7eb" }}>
                                {["Supplier","Cert Status","Expiry Date",`Planned ${currentYear} (t)`,`Planned ${currentYear+1} (t)`,""].map(h => (
                                    <th key={h} style={{ textAlign:"left", padding:"12px 16px", fontSize:13, fontWeight:600, color:"#4b5563" }}>{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {overview.map(row => (
                                <tr key={row.SupplierID} style={{ borderBottom:"1px solid #f3f4f6" }}>
                                    <td style={{ padding:"14px 16px", fontSize:14, fontWeight:600, color:"#111827" }}>{row.SupplierName}</td>
                                    <td style={{ padding:"14px 16px" }}>
                                        <span className={`badge ${row.CertStatus.includes("Valid") ? "badge-success" : row.CertStatus.includes("Soon") ? "badge-warning" : "badge-danger"}`}>
                                            {row.CertStatus}
                                        </span>
                                    </td>
                                    <td style={{ padding:"14px 16px", fontSize:14, color:"#4b5563" }}>{fmt(row.ExpiryDate)}</td>
                                    <td style={{ padding:"14px 16px", fontSize:14, color:"#4b5563" }}>{row.PlannedCurrent ? row.PlannedCurrent.toLocaleString() : "—"}</td>
                                    <td style={{ padding:"14px 16px", fontSize:14, color:"#4b5563" }}>{row.PlannedNext ? row.PlannedNext.toLocaleString() : "—"}</td>
                                    <td style={{ padding:"14px 16px", textAlign:"right" }}>
                                        <button className="btn btn-secondary btn-sm" onClick={() => openDetail(row.SupplierID)}>View / Edit</button>
                                    </td>
                                </tr>
                            ))}
                            {overview.length === 0 && !loading && (
                                <tr><td colSpan={6} style={{ textAlign:"center", padding:48, color:"#9ca3af", fontSize:14 }}>
                                    No suppliers found. Click "+ Add Supplier" to get started.
                                </td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════ */}
            {/* DETAIL VIEW                                                      */}
            {/* ══════════════════════════════════════════════════════════════ */}
            {view === "detail" && selected && (
                <div style={{ display:"grid", gridTemplateColumns:"300px 1fr", gap:24 }}>

                    {/* ── Sidebar ─────────────────────────────────────────── */}
                    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

                        {/* Info card */}
                        <div style={cardStyle}>
                            <h3 style={sectionTitle}>{editingSupplier ? `✏️ Editing: ${selected.SupplierName}` : "Supplier Info"}</h3>
                            {editingSupplier ? (
                                <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
                                    <Field label="Supplier Name *">
                                        <input style={inputStyle} value={supplierForm.SupplierName||""} onChange={e => setSupplierForm({...supplierForm, SupplierName: e.target.value})} />
                                    </Field>
                                    <Field label="Country">
                                        <input style={inputStyle} value={supplierForm.Country||""} onChange={e => setSupplierForm({...supplierForm, Country: e.target.value})} />
                                    </Field>
                                    <Field label="Contact Person">
                                        <input style={inputStyle} value={supplierForm.ContactPerson||""} onChange={e => setSupplierForm({...supplierForm, ContactPerson: e.target.value})} />
                                    </Field>
                                    <Field label="Email">
                                        <input style={inputStyle} type="email" value={supplierForm.Email||""} onChange={e => setSupplierForm({...supplierForm, Email: e.target.value})} />
                                    </Field>
                                    <Field label="Phone">
                                        <input style={inputStyle} value={supplierForm.Phone||""} onChange={e => setSupplierForm({...supplierForm, Phone: e.target.value})} />
                                    </Field>
                                    <Field label="Status">
                                        <select style={inputStyle} value={supplierForm.Status||"Active"} onChange={e => setSupplierForm({...supplierForm, Status: e.target.value})}>
                                            <option>Active</option>
                                            <option>Inactive</option>
                                            <option>Suspended</option>
                                        </select>
                                    </Field>
                                    <Field label="Conversion Factor (m³/mt)">
                                        <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                                            <input
                                                style={{ ...inputStyle, width:90 }}
                                                type="text"
                                                value={supplierForm.ConversionFactor === null || supplierForm.ConversionFactor === undefined ? "" : supplierForm.ConversionFactor}
                                                onChange={e => {
                                                    const val = e.target.value;
                                                    if (val === "" || /^\d*\.?\d*$/.test(val)) {
                                                        setSupplierForm({...supplierForm, ConversionFactor: val as any});
                                                    }
                                                }}
                                                placeholder="1.25"
                                            />
                                            <span style={{ fontSize:12, color:"#9ca3af", whiteSpace:"nowrap" }}>m³/mt</span>
                                        </div>
                                        <div style={{ fontSize:10, color:"#9ca3af", marginTop:2 }}>SAF default: 1.25 | Used in certificate volume conversion</div>
                                    </Field>
                                </div>
                            ) : (
                                <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                                    <InfoRow label="Supplier Name" value={selected.SupplierName} />
                                    <InfoRow label="Country" value={selected.Country} />
                                    <InfoRow label="Contact" value={selected.ContactPerson} />
                                    <InfoRow label="Email" value={selected.Email} />
                                    <InfoRow label="Phone" value={selected.Phone} />
                                    <InfoRow label="Status" value={
                                        <span className={`badge ${selected.Status==="Active" ? "badge-success" : "badge-secondary"}`}>{selected.Status}</span>
                                    } />
                                    <InfoRow label="Conv. Factor" value={
                                        <span style={{ fontWeight:600 }}>
                                            {Number(selected.ConversionFactor ?? 1.25).toFixed(4)}
                                            <span style={{ fontWeight:400, color:"#9ca3af", marginLeft:4, fontSize:11 }}>m³/mt</span>
                                        </span>
                                    } />
                                </div>
                            )}
                        </div>

                        {/* Active cert summary */}
                        <div style={{ ...cardStyle, borderLeft:"4px solid #3b82f6" }}>
                            <h3 style={sectionTitle}>Supplier Certificate</h3>
                            {certs.length > 0 ? (
                                <>
                                    <p style={{ fontWeight:700, fontSize:16, margin:0 }}>{certs[0].certificate_number}</p>
                                    <p style={{ color:"#6b7280", fontSize:13, margin:"4px 0 10px" }}>{certs[0].certificate_type}</p>
                                    <span className={`badge ${certs[0].status==="Active" ? "badge-success" : "badge-danger"}`}>{certs[0].status}</span>
                                    <span style={{ fontSize:12, marginLeft:8, color:"#6b7280" }}>Expires {fmt(certs[0].valid_until)}</span>
                                </>
                            ) : (
                                <p style={{ color:"#6b7280", fontSize:13, margin:0 }}>No certificate on file</p>
                            )}
                        </div>
                    </div>

                    {/* ── Main panels ─────────────────────────────────────── */}
                    <div style={{ display:"flex", flexDirection:"column", gap:24 }}>

                        {/* Volume planning */}
                        <div style={cardStyle}>
                            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16 }}>
                                <h3 style={{ ...sectionTitle, margin:0 }}>Volume Planning</h3>
                                <button className="btn btn-secondary btn-sm" onClick={addVolRow}>+ Add Year</button>
                            </div>
                            <table style={{ width:"100%", borderCollapse:"collapse" }}>
                                <thead>
                                    <tr style={{ borderBottom:"2px solid #f3f4f6" }}>
                                        {["Year","Planned (mt)","Volume (m³)","Conv. Factor (m³/mt)","Actual (mt)","Actions"].map(h=>(
                                            <th key={h} style={{ textAlign:h==="Actions"?"right":"left", padding:"8px 0", fontSize:12, fontWeight:600, color:"#6b7280" }}>{h}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {vols.map(v => {
                                        const factor = editVolId === v.id
                                            ? (Number(editVolValues.factor) || 1.25)
                                            : (v.conversion_factor ?? 1.25);
                                        const plannedVal = editVolId === v.id
                                            ? (Number(editVolValues.planned) || v.planned_volume_tons)
                                            : v.planned_volume_tons;
                                        const plannedM3 = plannedVal ? (plannedVal * factor).toLocaleString(undefined, { maximumFractionDigits: 2 }) : "—";
                                        return (
                                        <tr key={v.id} style={{ borderBottom:"1px solid #f9fafb" }}>
                                            <td style={{ padding:"10px 0", fontWeight:600 }}>{v.year}</td>
                                            <td style={{ padding:"10px 0" }}>
                                                {editVolId === v.id
                                                    ? <input style={{ ...inputStyle, width:110 }} value={editVolValues.planned} onChange={e => setEditVolValues({...editVolValues, planned: e.target.value})} placeholder={String(v.planned_volume_tons ?? "")} />
                                                    : (v.planned_volume_tons?.toLocaleString() ?? "—")}
                                            </td>
                                            <td style={{ padding:"10px 0", color:"#6b7280", fontSize:12 }}>
                                                {plannedM3} m³
                                            </td>
                                            <td style={{ padding:"10px 0" }}>
                                                {editVolId === v.id
                                                    ? (
                                                        <span style={{ display:"flex", alignItems:"center", gap:4 }}>
                                                            <input style={{ ...inputStyle, width:70 }} type="text" value={editVolValues.factor}
                                                                onChange={e => {
                                                                    const val = e.target.value;
                                                                    if (val === "" || /^\d*\.?\d*$/.test(val)) {
                                                                        setEditVolValues({...editVolValues, factor: val});
                                                                    }
                                                                }}
                                                                placeholder="1.25" />
                                                            <span style={{ fontSize:11, color:"#9ca3af" }}>m³/mt</span>
                                                        </span>
                                                    )
                                                    : (
                                                        <span style={{ fontSize:12 }}>
                                                            <strong>{Number(v.conversion_factor ?? 1.25).toFixed(4)}</strong>
                                                            <span style={{ color:"#9ca3af", marginLeft:4 }}>m³/mt</span>
                                                        </span>
                                                    )}
                                            </td>
                                            <td style={{ padding:"10px 0" }}>
                                                {editVolId === v.id
                                                    ? <input style={{ ...inputStyle, width:110 }} value={editVolValues.actual} onChange={e => setEditVolValues({...editVolValues, actual: e.target.value})} placeholder={String(v.actual_volume_tons ?? "")} />
                                                    : (v.actual_volume_tons?.toLocaleString() ?? "—")}
                                            </td>
                                            <td style={{ padding:"10px 0", textAlign:"right" }}>
                                                {editVolId === v.id ? (
                                                    <>
                                                        <button style={linkBtn("#10b981")} onClick={() => saveVolEdit(v)}>Save</button>
                                                        <button style={linkBtn("#6b7280")} onClick={() => setEditVolId(null)}>Cancel</button>
                                                    </>
                                                ) : (
                                                    <button style={linkBtn("#3b82f6")} onClick={() => {
                                                        setEditVolId(v.id);
                                                        setEditVolValues({
                                                            planned: String(v.planned_volume_tons ?? ""),
                                                            actual: String(v.actual_volume_tons ?? ""),
                                                            factor: String(v.conversion_factor ?? "1.25")
                                                        });
                                                    }}>Edit</button>
                                                )}
                                            </td>
                                        </tr>
                                        );
                                    })}
                                    {vols.length === 0 && !showAddRow && (
                                        <tr><td colSpan={6} style={{ textAlign:"center", padding:24, color:"#9ca3af", fontSize:13 }}>No volume data. Click "+ Add Year" to add a row.</td></tr>
                                    )}
                                    {/* ── Inline add-new-row form ── */}
                                    {showAddRow && (() => {
                                        const newFactor = parseFloat(newVolValues.factor) || 1.25;
                                        const newPlanned = parseFloat(newVolValues.planned);
                                        const newM3 = !isNaN(newPlanned) && newPlanned > 0
                                            ? (newPlanned * newFactor).toLocaleString(undefined, { maximumFractionDigits: 2 })
                                            : "—";
                                        return (
                                            <tr style={{ background:"#f0f9ff", borderTop:"2px solid #3b82f6" }}>
                                                <td style={{ padding:"10px 0" }}>
                                                    <input style={{ ...inputStyle, width:70 }} type="number"
                                                        value={newVolValues.year}
                                                        onChange={e => setNewVolValues({...newVolValues, year: e.target.value})}
                                                        placeholder="Year" />
                                                </td>
                                                <td style={{ padding:"10px 0" }}>
                                                    <input style={{ ...inputStyle, width:110 }} type="number"
                                                        value={newVolValues.planned}
                                                        onChange={e => setNewVolValues({...newVolValues, planned: e.target.value})}
                                                        placeholder="e.g. 15000" />
                                                </td>
                                                <td style={{ padding:"10px 0", color:"#6b7280", fontSize:12 }}>
                                                    {newM3} m³
                                                </td>
                                                <td style={{ padding:"10px 0" }}>
                                                    <span style={{ display:"flex", alignItems:"center", gap:4 }}>
                                                        <input style={{ ...inputStyle, width:70 }} type="text"
                                                            value={newVolValues.factor}
                                                            onChange={e => {
                                                                const val = e.target.value;
                                                                if (val === "" || /^\d*\.?\d*$/.test(val)) {
                                                                    setNewVolValues({...newVolValues, factor: val});
                                                                }
                                                            }}
                                                            placeholder="1.25" />
                                                        <span style={{ fontSize:11, color:"#9ca3af" }}>m³/mt</span>
                                                    </span>
                                                </td>
                                                <td style={{ padding:"10px 0", color:"#9ca3af", fontSize:12 }}>—</td>
                                                <td style={{ padding:"10px 0", textAlign:"right" }}>
                                                    <button style={linkBtn("#10b981")} onClick={addVolRow} disabled={loading}>
                                                        {loading ? "Saving…" : "Save"}
                                                    </button>
                                                    <button style={linkBtn("#6b7280")} onClick={() => setShowAddRow(false)}>Cancel</button>
                                                </td>
                                            </tr>
                                        );
                                    })()}
                                </tbody>
                            </table>
                        </div>

                        {/* Certificate history */}
                        <div style={cardStyle}>
                            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16 }}>
                                <h3 style={{ ...sectionTitle, margin:0 }}>Supplier Certificate History</h3>
                                <button className="btn btn-secondary btn-sm" onClick={() => { setCertForm(BLANK_CERT); setShowCertModal(true); }}>+ Upload Supplier Certificate</button>
                            </div>
                            <table style={{ width:"100%", borderCollapse:"collapse" }}>
                                <thead>
                                    <tr style={{ borderBottom:"2px solid #f3f4f6" }}>
                                        {["Cert #","Type","Valid From","Valid Until","Status"].map(h=>(
                                            <th key={h} style={{ textAlign:"left", padding:"8px 0", fontSize:12, fontWeight:600, color:"#6b7280" }}>{h}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {certs.map(c => (
                                        <tr key={c.id} style={{ borderBottom:"1px solid #f9fafb" }}>
                                            <td style={{ padding:"10px 0", fontWeight:600, fontSize:13 }}>{c.certificate_number}</td>
                                            <td style={{ padding:"10px 0", fontSize:13 }}>{c.certificate_type}</td>
                                            <td style={{ padding:"10px 0", fontSize:13 }}>{fmt(c.valid_from)}</td>
                                            <td style={{ padding:"10px 0", fontSize:13 }}>{fmt(c.valid_until)}</td>
                                            <td style={{ padding:"10px 0" }}>
                                                <span className={`badge ${c.status==="Active" ? "badge-success" : "badge-danger"}`}>{c.status}</span>
                                            </td>
                                        </tr>
                                    ))}
                                    {certs.length === 0 && (
                                        <tr><td colSpan={5} style={{ textAlign:"center", padding:24, color:"#9ca3af", fontSize:13 }}>No certificates recorded.</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════ */}
            {/* ONBOARDING WIZARD                                               */}
            {/* ══════════════════════════════════════════════════════════════ */}
            {view === "onboarding" && (
                <div style={{ maxWidth:860, margin:"0 auto" }}>
                    {/* Step progress */}
                    <div style={{ display:"flex", gap:8, marginBottom:32 }}>
                        {[1,2,3].map(s => (
                            <div key={s} style={{ flex:1 }}>
                                <div style={{ height:4, background: onboardStep >= s ? "#3b82f6" : "#e5e7eb", borderRadius:2, marginBottom:6 }} />
                                <span style={{ fontSize:12, fontWeight:600, color: onboardStep === s ? "#3b82f6" : "#9ca3af" }}>
                                    Step {s}: {["Supplier Info","Certification","Volume Planning"][s-1]}
                                </span>
                            </div>
                        ))}
                    </div>

                    <div style={{ ...cardStyle, padding:40 }}>
                        {/* ─ Step 1 ─ */}
                        {onboardStep === 1 && (
                            <>
                                <h3 style={{ fontSize:20, fontWeight:700, marginBottom:24 }}>Supplier Information</h3>
                                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:20 }}>
                                    <Field label="Supplier ID *">
                                        <input style={inputStyle} value={supplierForm.SupplierID||""} onChange={e => setSupplierForm({...supplierForm, SupplierID: e.target.value})} placeholder="e.g. SUP-001" />
                                    </Field>
                                    <Field label="Supplier Name *">
                                        <input style={inputStyle} value={supplierForm.SupplierName||""} onChange={e => setSupplierForm({...supplierForm, SupplierName: e.target.value})} />
                                    </Field>
                                    <Field label="Country">
                                        <input style={inputStyle} value={supplierForm.Country||""} onChange={e => setSupplierForm({...supplierForm, Country: e.target.value})} placeholder="e.g. Germany" />
                                    </Field>
                                    <Field label="Contact Person">
                                        <input style={inputStyle} value={supplierForm.ContactPerson||""} onChange={e => setSupplierForm({...supplierForm, ContactPerson: e.target.value})} />
                                    </Field>
                                    <Field label="Email">
                                        <input style={inputStyle} type="email" value={supplierForm.Email||""} onChange={e => setSupplierForm({...supplierForm, Email: e.target.value})} />
                                    </Field>
                                    <Field label="Phone">
                                        <input style={inputStyle} value={supplierForm.Phone||""} onChange={e => setSupplierForm({...supplierForm, Phone: e.target.value})} />
                                    </Field>
                                </div>
                                <div style={{ marginTop:32 }}>
                                    <button className="btn btn-primary" onClick={() => {
                                        if (!supplierForm.SupplierID || !supplierForm.SupplierName) { alert("Supplier ID and Name are required."); return; }
                                        setOnboardStep(2);
                                    }}>Continue →</button>
                                </div>
                            </>
                        )}

                        {/* ─ Step 2 ─ */}
                        {onboardStep === 2 && (
                            <>
                                <h3 style={{ fontSize:20, fontWeight:700, marginBottom:4 }}>Certificate Details</h3>
                                <p style={{ color:"#6b7280", marginBottom:24 }}>Optional — you can add certificates later from the supplier detail view.</p>
                                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:20 }}>
                                    <Field label="Certificate Type">
                                        <select style={inputStyle} value={certForm.certificate_type} onChange={e => setCertForm({...certForm, certificate_type: e.target.value})}>
                                            {CERT_TYPES.map(t => <option key={t}>{t}</option>)}
                                        </select>
                                    </Field>
                                    <Field label="Certificate Number">
                                        <input style={inputStyle} value={certForm.certificate_number} onChange={e => setCertForm({...certForm, certificate_number: e.target.value})} placeholder="e.g. ISCC-EU-2024-001" />
                                    </Field>
                                    <Field label="Valid From">
                                        <SmartDateInput value={certForm.valid_from} onChange={v => setCertForm({...certForm, valid_from: v})} />
                                    </Field>
                                    <Field label="Valid Until">
                                        <SmartDateInput value={certForm.valid_until} onChange={v => setCertForm({...certForm, valid_until: v})} />
                                    </Field>
                                </div>
                                <div style={{ marginTop:32, display:"flex", gap:12 }}>
                                    <button className="btn btn-secondary" onClick={() => setOnboardStep(1)}>← Back</button>
                                    <button className="btn btn-primary" onClick={() => setOnboardStep(3)}>Continue →</button>
                                </div>
                            </>
                        )}

                        {/* ─ Step 3 ─ */}
                        {onboardStep === 3 && (
                            <>
                                <h3 style={{ fontSize:20, fontWeight:700, marginBottom:4 }}>Volume Planning</h3>
                                <p style={{ color:"#6b7280", marginBottom:24 }}>Set the anticipated SAF volume per year for this supplier.</p>
                                <div style={{ background:"#f9fafb", borderRadius:8, padding:20 }}>
                                    <div style={{ display:"grid", gridTemplateColumns:"100px 1fr 120px 80px", gap:12, marginBottom:8, fontSize:12, fontWeight:600, color:"#9ca3af" }}>
                                        <div>YEAR</div><div>PLANNED (mt)</div><div>CONV. FACTOR (m³/mt)</div><div></div>
                                    </div>
                                    {planRows.map((r, i) => {
                                        const fac = parseFloat(r.factor) || 1.25;
                                        const pl = parseFloat(r.planned);
                                        const m3 = !isNaN(pl) && pl > 0 ? (pl * fac).toLocaleString(undefined, { maximumFractionDigits: 2 }) : "—";
                                        return (
                                        <div key={i} style={{ display:"grid", gridTemplateColumns:"100px 1fr 120px 80px", gap:12, marginBottom:10, alignItems:"flex-start" }}>
                                            <input style={inputStyle} type="number" value={r.year} onChange={e => { const n=[...planRows]; n[i].year=parseInt(e.target.value); setPlanRows(n); }} />
                                            <div>
                                                <input style={inputStyle} type="number" value={r.planned} onChange={e => { const n=[...planRows]; n[i].planned=e.target.value; setPlanRows(n); }} placeholder="e.g. 15000" />
                                                {m3 !== "—" && <div style={{ fontSize:11, color:"#6b7280", marginTop:2 }}>{m3} m³</div>}
                                            </div>
                                            <span style={{ display:"flex", alignItems:"center", gap:4, paddingTop:2 }}>
                                                <input style={{ ...inputStyle, width:70 }} type="text"
                                                    value={r.factor}
                                                    onChange={e => {
                                                        const val = e.target.value;
                                                        if (val === "" || /^\d*\.?\d*$/.test(val)) {
                                                            const n=[...planRows];
                                                            n[i].factor=val;
                                                            setPlanRows(n);
                                                        }
                                                    }}
                                                    placeholder="1.25" />
                                                <span style={{ fontSize:11, color:"#9ca3af" }}>m³/mt</span>
                                            </span>
                                            <button style={linkBtn("#ef4444")} onClick={() => setPlanRows(planRows.filter((_,idx)=>idx!==i))}>Remove</button>
                                        </div>
                                        );
                                    })}
                                    <button className="btn btn-secondary btn-sm" style={{ marginTop:8 }} onClick={() => setPlanRows([...planRows, { year: (planRows.at(-1)?.year ?? currentYear)+1, planned:"", factor:"1.25" }])}>
                                        + Add Year
                                    </button>
                                </div>
                                <div style={{ marginTop:32, display:"flex", gap:12 }}>
                                    <button className="btn btn-secondary" onClick={() => setOnboardStep(2)}>← Back</button>
                                    <button className="btn btn-primary" disabled={loading} onClick={saveOnboarding}>
                                        {loading ? "Saving…" : "✓ Create Supplier Record"}
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════ */}
            {/* MODAL: Add Certificate                                          */}
            {/* ══════════════════════════════════════════════════════════════ */}
            {showCertModal && (
                <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.45)", zIndex:200, display:"flex", alignItems:"center", justifyContent:"center" }}>
                    <div style={{ background:"#fff", borderRadius:16, padding:32, width:"100%", maxWidth:520, boxShadow:"0 20px 60px rgba(0,0,0,0.15)" }}>
                        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:24 }}>
                            <h2 style={{ fontSize:20, fontWeight:700, margin:0 }}>Upload New Supplier Certificate</h2>
                            <button style={{ background:"none", border:"none", fontSize:20, cursor:"pointer", color:"#6b7280" }} onClick={() => setShowCertModal(false)}>✕</button>
                        </div>
                        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:16 }}>
                            <div style={{ gridColumn:"span 2" }}>
                                <Field label="Certificate Number *">
                                    <input style={inputStyle} value={certForm.certificate_number} onChange={e => setCertForm({...certForm, certificate_number: e.target.value})} placeholder="e.g. ISCC-EU-2024-001" />
                                </Field>
                            </div>
                            <Field label="Certificate Type">
                                <select style={inputStyle} value={certForm.certificate_type} onChange={e => setCertForm({...certForm, certificate_type: e.target.value})}>
                                    {CERT_TYPES.map(t => <option key={t}>{t}</option>)}
                                </select>
                            </Field>
                            <Field label="Issued Date">
                                <SmartDateInput value={certForm.issued_date} onChange={v => setCertForm({...certForm, issued_date: v})} />
                            </Field>
                            <Field label="Valid From">
                                <SmartDateInput value={certForm.valid_from} onChange={v => setCertForm({...certForm, valid_from: v})} />
                            </Field>
                            <Field label="Valid Until">
                                <SmartDateInput value={certForm.valid_until} onChange={v => setCertForm({...certForm, valid_until: v})} />
                            </Field>
                        </div>
                        <div style={{ display:"flex", gap:12, marginTop:24 }}>
                            <button className="btn btn-primary" style={{ flex:1 }} disabled={loading} onClick={saveCert}>
                                {loading ? "Saving…" : "Save Certificate"}
                            </button>
                            <button className="btn btn-secondary" style={{ flex:1 }} onClick={() => setShowCertModal(false)}>Cancel</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Loading spinner */}
            {loading && <div style={{ position:"fixed", bottom:24, right:24, background:"#1f2937", color:"#fff", padding:"10px 20px", borderRadius:8, fontSize:13, zIndex:300 }}>⏳ Working…</div>}

            {/* Shared styles */}
            <style>{`
                .badge { display:inline-flex; align-items:center; padding:2px 10px; border-radius:9999px; font-size:12px; font-weight:600; }
                .badge-success { background:#dcfce7; color:#166534; }
                .badge-warning { background:#fef3c7; color:#92400e; }
                .badge-danger  { background:#fee2e2; color:#991b1b; }
                .badge-secondary { background:#f3f4f6; color:#374151; }
                .btn-sm { padding:6px 14px !important; font-size:13px !important; }
            `}</style>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Small reusable sub-components
// ─────────────────────────────────────────────────────────────────────────────
function AlertCard({ variant, icon, title, text }: { variant:"warning"|"danger", icon:string, title:string, text:string }) {
    const bg = variant === "danger" ? "#fef2f2" : "#fffbeb";
    const border = variant === "danger" ? "#fecaca" : "#fde68a";
    return (
        <div style={{ flex:1, display:"flex", gap:12, alignItems:"flex-start", padding:16, background:bg, border:`1px solid ${border}`, borderRadius:12 }}>
            <span style={{ fontSize:20 }}>{icon}</span>
            <div>
                <p style={{ fontWeight:600, margin:0, fontSize:14 }}>{title}</p>
                <p style={{ color:"#4b5563", margin:"4px 0 0", fontSize:13 }}>{text}</p>
            </div>
        </div>
    );
}

function Field({ label, children }: { label: string, children: React.ReactNode }) {
    return (
        <div>
            <label style={{ display:"block", fontSize:12, fontWeight:600, color:"#374151", marginBottom:4, textTransform:"uppercase", letterSpacing:"0.04em" }}>{label}</label>
            {children}
        </div>
    );
}

function InfoRow({ label, value }: { label: string, value: any }) {
    return (
        <div>
            <span style={{ display:"block", fontSize:11, fontWeight:600, color:"#9ca3af", textTransform:"uppercase", letterSpacing:"0.04em" }}>{label}</span>
            <span style={{ display:"block", fontSize:14, fontWeight:500, color:"#111827", marginTop:2 }}>{value || "—"}</span>
        </div>
    );
}

const cardStyle: React.CSSProperties = {
    background:"#fff", border:"1px solid #e5e7eb", borderRadius:12, padding:20
};
const sectionTitle: React.CSSProperties = {
    fontSize:15, fontWeight:700, color:"#111827", marginBottom:12
};
const inputStyle: React.CSSProperties = {
    width:"100%", padding:"8px 12px", border:"1px solid #d1d5db", borderRadius:6, fontSize:14, boxSizing:"border-box"
};
function linkBtn(color: string): React.CSSProperties {
    return { background:"none", border:"none", padding:"0 8px", color, fontWeight:600, cursor:"pointer", fontSize:13 };
}
