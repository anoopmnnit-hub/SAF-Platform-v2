export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";

function getToken(): string | null {
  return localStorage.getItem("access_token");
}

/** Returns headers for raw fetch() calls (uploads, deletes that bypass request()) */
function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getToken();
  return {
    "Bypass-Tunnel-Reminder": "true",
    ...(token ? { "Authorization": `Bearer ${token}` } : {}),
    ...extra,
  };
}

function handleUnauthorized() {
  localStorage.removeItem("access_token");
  localStorage.removeItem("user");
  window.location.href = "/login";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const res = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      "Bypass-Tunnel-Reminder": "true",
      ...(token ? { "Authorization": `Bearer ${token}` } : {}),
      ...(init && init.headers),
    },
    ...init,
  });

  if (res.status === 401 || res.status === 403) {
    handleUnauthorized();
    throw new Error("Session expired. Please log in again.");
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${res.status} ${res.statusText}: ${text}`);
  }

  return res.json() as Promise<T>;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}

// Deliveries
export interface Delivery {
  DeliveryID: string;
  DeliveryDate: string;
  Supplier: string;
  BatchNo: string;
  Volume: number;
  Unit: string;
  FeedstockReported?: string | null;
  PathwayReported?: string | null;
  Location?: string | null;
  FileLink?: string | null;
}

export interface DeliveryFilters {
  page?: number;
  size?: number;
  supplier?: string;
  unit?: string;
  location?: string;
  date_start?: string;
  date_end?: string;
}

export function getDeliveries(filters: DeliveryFilters = {}) {
  const query = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") {
      query.append(k, String(v));
    }
  });
  const qs = query.toString() ? `?${query.toString()}` : "";
  return request<PaginatedResponse<Delivery>>(`/api/v1/deliveries/${qs}`);
}

export function createDelivery(payload: Delivery) {
  return request<Delivery>("/api/v1/deliveries/", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateDelivery(id: string, payload: Delivery) {
  return request<Delivery>(`/api/v1/deliveries/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteDelivery(id: string): Promise<void> {
  return fetch(`${API_BASE_URL}/api/v1/deliveries/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: authHeaders(),
  }).then((res) => {
    if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
  });
}

export function uploadDeliveries(file: File): Promise<AsyncUploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return fetch(`${API_BASE_URL}/api/v1/deliveries/upload`, {
    method: "POST",
    headers: authHeaders(),
    body: formData,
  }).then(async (res) => {
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Upload failed: ${res.statusText} - ${text}`);
    }
    return res.json();
  });
}

export function getDeliveryUploadStatus(logId: number): Promise<UploadLog> {
  return fetch(`${API_BASE_URL}/api/v1/deliveries/upload-logs/${logId}`, {
    headers: authHeaders(),
  }).then((res) => {
    if (!res.ok) throw new Error("Failed to fetch upload status");
    return res.json();
  });
}

export function getDeliveryUploadLogs(filters: UploadLogFilters = {}): Promise<PaginatedResponse<UploadLog>> {
  const query = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "" && v !== false) {
      query.append(k, String(v));
    }
  });
  const qs = query.toString() ? `?${query.toString()}` : "";
  return request<PaginatedResponse<UploadLog>>(`/api/v1/deliveries/upload-logs${qs}`);
}

export function previewDeliveryUpload(logId: number) {
  return request<{ columns: string[], rows: Record<string, any>[] }>(`/api/v1/deliveries/upload-logs/${logId}/preview`);
}

export interface UploadResultItem {
  row: number;
  id: string;
  extracted_data?: Record<string, any> | null;  // full LLM JSON for PDFs
  reason?: string;                               // present on skipped items
  error?: string;                                // present on error items
}

export interface UploadResult {
  message?: string;
  successful: UploadResultItem[];
  skipped: UploadResultItem[];
  errors: UploadResultItem[];
}

export interface AsyncUploadResponse {
  log_id: number;
  message: string;
  status: string;
}

export interface UploadLog {
  id: number;
  filename: string;
  timestamp: string;
  status: string;
  summary?: string;
  details?: UploadResult;
}

export interface UploadLogFilters {
  page?: number;
  size?: number;
  date_start?: string;
  date_end?: string;
  status?: string;
  has_errors?: boolean;
  has_skipped?: boolean;
  has_successful?: boolean;
}

// Suppliers
export interface Supplier {
  SupplierID: string;
  SupplierName: string;
  
  // New onboarding fields
  Country?: string | null;
  ContactPerson?: string | null;
  Email?: string | null;
  Phone?: string | null;
  Status?: string | null;

  // Legacy fields (some deprecated in UI but kept in DB)
  CertificateNo?: string | null;
  CertificateValidFrom?: string | null;
  CertificateValidTo?: string | null;
  TotalVolumePlanned?: number | null;
  Unit?: string | null;
  VolumeStartDate?: string | null;
  VolumeEndDate?: string | null;
  PlausabilityCheck1?: string | null;
  PlausabilityCheck2?: string | null;
  PlausabilityCheckCriteria3?: string | null;
  AllowedDeliveryLocation?: string | null;
  DensityFactor?: number | null;
  ConversionFactor?: number | null;       // e.g. 1.25 m3/mt — supplier-level CF
  ConversionFactorUnit?: string | null;   // e.g. "m3/mt"
  is_valid?: boolean | null;
}

export interface SupplierCertificate {
  id: number;
  supplier_id: string;
  certificate_type: string;
  certificate_number: string;
  issued_date: string;
  valid_from: string;
  valid_until: string;
  status: string;
  uploaded_file?: string | null;
  created_at: string;
  cert_status?: string; // Color logic from backend
}

export interface SupplierVolume {
  id: number;
  supplier_id: string;
  year: number;
  planned_volume_tons: number;
  actual_volume_tons?: number | null;
  conversion_factor?: number | null;        // e.g. 1.25
  conversion_factor_unit?: string | null;   // e.g. "m3/mt"
  created_at: string;
}

export interface ComplianceOverview {
  SupplierID: string;
  SupplierName: string;
  CertStatus: string;   // 🟢 Valid, 🟡 Expiring Soon, 🔴 Expired
  ExpiryDate: string | null;
  PlannedCurrent: number;
  PlannedNext: number;
}

export interface SupplierFilters {
  page?: number;
  size?: number;
  supplier_name?: string;
  unit?: string;
}

export function getSuppliers(filters: SupplierFilters = {}) {
  const query = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") {
      query.append(k, String(v));
    }
  });
  const qs = query.toString() ? `?${query.toString()}` : "";
  return request<PaginatedResponse<Supplier>>(`/api/v1/suppliers/${qs}`);
}

export function getComplianceOverview() {
  return request<ComplianceOverview[]>("/api/v1/suppliers/compliance-overview");
}

export function getSupplier(id: string) {
  return request<Supplier>(`/api/v1/suppliers/${encodeURIComponent(id)}`);
}

export function createSupplier(payload: Supplier) {
  return request<Supplier>("/api/v1/suppliers/", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateSupplier(id: string, payload: Supplier) {
  return request<Supplier>(`/api/v1/suppliers/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteSupplier(id: string): Promise<void> {
  return fetch(`${API_BASE_URL}/api/v1/suppliers/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: authHeaders(),
  }).then((res) => {
    if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
  });
}

// Certificates history
export function getSupplierCertificates(supplierId: string) {
  return request<SupplierCertificate[]>(`/api/v1/suppliers/${encodeURIComponent(supplierId)}/certificates`);
}

export function addSupplierCertificate(supplierId: string, payload: Partial<SupplierCertificate>) {
  return request<SupplierCertificate>(`/api/v1/suppliers/${encodeURIComponent(supplierId)}/certificates`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Volume planning
export function getSupplierVolumes(supplierId: string) {
  return request<SupplierVolume[]>(`/api/v1/suppliers/${encodeURIComponent(supplierId)}/volumes`);
}

export function addSupplierVolume(supplierId: string, payload: Partial<SupplierVolume>) {
  return request<SupplierVolume>(`/api/v1/suppliers/${encodeURIComponent(supplierId)}/volumes`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateSupplierVolume(supplierId: string, volId: number, payload: Partial<SupplierVolume>) {
  return request<SupplierVolume>(`/api/v1/suppliers/${encodeURIComponent(supplierId)}/volumes/${volId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function uploadSuppliers(file: File): Promise<AsyncUploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return fetch(`${API_BASE_URL}/api/v1/suppliers/upload`, {
    method: "POST",
    headers: authHeaders(),
    body: formData,
  }).then(async (res) => {
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Upload failed: ${res.statusText} - ${text}`);
    }
    return res.json();
  });
}


// Certificates
export interface Certificate {
  // Core (original 10 — always present / required for create)
  CertificateID: string;
  BatchNo: string;
  CertifiedVolume: number;
  Feedstock: string;
  Pathway: string;
  GHGIntensity: number;
  CountryOfOrigin: string;
  IssuingBody: string;
  IssueDate: string;
  FileLink?: string | null;

  // Field 2 – Issuance
  DateOfIssuance?: string | null;
  // Field 3 – Contract
  ContractNumber?: string | null;
  // Fields 4-6 – Supplier
  SupplierName?: string | null;
  SupplierAddress?: string | null;
  SupplierCountry?: string | null;
  SupplierCertSystem?: string | null;
  // Fields 7-9 – Recipient
  CertNumber?: string | null;
  RecipientName?: string | null;
  RecipientAddress?: string | null;
  RecipientCountry?: string | null;
  // Fields 10-12 – Logistics
  DispatchPointAddress?: string | null;
  ReceivingPointAddress?: string | null;
  DateOfDispatch?: string | null;
  // Fields 13-18 – Product & origin
  ProductType?: string | null;
  RawMaterialType?: string | null;
  AdditionalInformation?: string | null;
  CountryOfRawMaterialOrigin?: string | null;
  CountryOfBiofuelProduction?: string | null;
  StartDateOfBiofuelUse?: string | null;
  // Fields 19-22 – Quantity & energy
  CertifiedQuantityMT?: number | null;
  CertifiedQuantityM3?: number | null;
  QuantitySource?: string | null;     // 'mt' | 'm3' – which unit was in the PDF
  ConversionFactor?: number | null;   // e.g. 1.25 m3/mt
  EnergyContentMJ?: number | null;
  TotalGHGEmissions?: number | null;
  // Fields 23-33 – Compliance checkboxes (Yes/No/"")
  EUREDCompliant?: string | null;
  ISCCCompliant?: string | null;
  ChainOfCustody?: string | null;
  ComplyWithArt29RED3?: string | null;
  CultivatedAsIntermediateCrop?: string | null;
  LowILUCRisk?: string | null;
  MeetsDefinitionOfWaste?: string | null;
  PermitNumberWaste?: string | null;
  SupportForProduction?: string | null;
  SupportScheme?: string | null;
  DefaultRED3Applied?: string | null;
  // Fields 34-42 – GHG components
  Eec?: string | null;
  El?: string | null;
  Ep?: string | null;
  Etd?: string | null;
  Eu?: string | null;
  Esca?: string | null;
  Eccs?: string | null;
  Eccr?: string | null;
  EUnit?: string | null;
  // Fields 43-44
  ESCASavings?: string | null;
  NUTS2Area?: string | null;
  // Fields 45-46 – Allocation
  AllocatedToHeat?: string | null;
  AllocatedToElectricity?: string | null;
  // Fields 47-51 – Sector flags
  Transport?: string | null;
  ElectricityProduction?: string | null;
  ElectricityOutermost?: string | null;
  HeatingAndCooling?: string | null;
  CoalSubstitution?: string | null;
  // Fields 52-55 – Certification flags
  FSS?: string | null;
  EUDR?: string | null;
  NonGMOFood?: string | null;
  NonGMOTechnical?: string | null;
  // Extended fields 56-58
  Others?: string | null;
}

export interface CertificateFilters {
  page?: number;
  size?: number;
  feedstock?: string;
  pathway?: string;
  origin?: string;
  issuing_body?: string;
  issue_date_start?: string;
  issue_date_end?: string;
}

export function getCertificates(filters: CertificateFilters = {}) {
  const query = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") {
      query.append(k, String(v));
    }
  });
  const qs = query.toString() ? `?${query.toString()}` : "";
  return request<PaginatedResponse<Certificate>>(`/api/v1/certificates/${qs}`);
}

export function getCertificatePdfUrl(id: string): Promise<{ url: string }> {
  return request<{ url: string }>(`/api/v1/certificates/${encodeURIComponent(id)}/pdf-url`, {
    method: "GET",
  });
}

export function getUploadLogPdfUrl(id: number): Promise<{ url: string }> {
  return request<{ url: string }>(`/api/v1/certificates/upload-logs/${id}/pdf-url`, {
    method: "GET",
  });
}

export function createCertificate(payload: Certificate) {
  return request<Certificate>("/api/v1/certificates/", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCertificate(id: string, payload: Certificate) {
  return request<Certificate>(`/api/v1/certificates/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteCertificate(id: string): Promise<void> {
  return fetch(`${API_BASE_URL}/api/v1/certificates/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: authHeaders(),
  }).then((res) => {
    if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
  });
}

export function uploadCertificates(file: File): Promise<AsyncUploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return fetch(`${API_BASE_URL}/api/v1/certificates/upload`, {
    method: "POST",
    headers: authHeaders(),
    body: formData,
  }).then(async (res) => {
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Upload failed: ${res.statusText} - ${text}`);
    }
    return res.json();
  });
}

export function uploadCertificatesBatch(files: FileList): Promise<{ message: string; files: any[] }> {
  const formData = new FormData();
  for (let i = 0; i < files.length; i++) {
    formData.append("files", files[i]);
  }
  return fetch(`${API_BASE_URL}/api/v1/certificates/upload-batch`, {
    method: "POST",
    headers: authHeaders(),
    body: formData,
  }).then(async (res) => {
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Batch upload failed: ${res.statusText} - ${text}`);
    }
    return res.json();
  });
}

export function getCertificateUploadStatus(logId: number): Promise<UploadLog> {
  return fetch(`${API_BASE_URL}/api/v1/certificates/upload-logs/${logId}`, {
    headers: authHeaders(),
  }).then((res) => {
    if (!res.ok) throw new Error("Failed to fetch upload status");
    return res.json();
  });
}

export function getCertificateUploadLogs(filters: UploadLogFilters = {}): Promise<PaginatedResponse<UploadLog>> {
  const query = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "" && v !== false) {
      query.append(k, String(v));
    }
  });
  const qs = query.toString() ? `?${query.toString()}` : "";
  return request<PaginatedResponse<UploadLog>>(`/api/v1/certificates/upload-logs${qs}`);
}

export function deleteCertificateUploadLog(logId: number, deleteRecord: boolean = false): Promise<{ message: string; file_deleted: boolean; certificate_record_deleted: boolean }> {
  return fetch(`${API_BASE_URL}/api/v1/certificates/upload-logs/${logId}?delete_record=${deleteRecord}`, {
    method: "DELETE",
    headers: authHeaders(),
  }).then(async (res) => {
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Delete failed: ${res.statusText} - ${text}`);
    }
    return res.json();
  });
}

// Dashboard
export interface DashboardStats {
  certified_volume: number;
  total_planned: number;
  mandate_fulfillment: number;
  avg_ghg_intensity: number;
  year: number;
  airport_distribution: { name: string; value: number }[];
  country_distribution: { name: string; value: number }[];
  ghg_intensity_trend: { month: string; avg_ghg: number }[];
}

export interface DashboardFilters {
  year?: number;
}

export function getDashboardStats(filters: DashboardFilters = {}) {
  const query = new URLSearchParams();
  if (filters.year) {
    query.append("year", String(filters.year));
  }
  const qs = query.toString() ? `?${query.toString()}` : "";
  return request<DashboardStats>(`/api/v1/dashboard/stats${qs}`);
}
