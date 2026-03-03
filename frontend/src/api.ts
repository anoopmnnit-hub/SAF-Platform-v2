export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(init && init.headers),
    },
    ...init,
  });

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
  return request<PaginatedResponse<Delivery>>(`/api/v1/deliveries${qs}`);
}

export function createDelivery(payload: Delivery) {
  return request<Delivery>("/api/v1/deliveries", {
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
  }).then((res) => {
    if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
  });
}

export function uploadDeliveries(file: File): Promise<AsyncUploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return fetch(`${API_BASE_URL}/api/v1/deliveries/upload`, {
    method: "POST",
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
  return fetch(`${API_BASE_URL}/api/v1/deliveries/upload-logs/${logId}`).then((res) => {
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

// Contracts
export interface Contract {
  ContractID: string;
  Supplier: string;
  TotalVolume: number;
  VolumeUnit: string;
  Feedstock: string;
  ProductionPathway: string;
  REDCategory: string;
  StartDate: string;
  EndDate: string;
  remaining_volume?: number | null;
  is_expired?: boolean | null;
}

export interface ContractFilters {
  page?: number;
  size?: number;
  supplier?: string;
  volume_unit?: string;
  feedstock?: string;
  production_pathway?: string;
  status?: string;
  valid_until_start?: string;
  valid_until_end?: string;
}

export function getContracts(filters: ContractFilters = {}) {
  const query = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") {
      query.append(k, String(v));
    }
  });
  const qs = query.toString() ? `?${query.toString()}` : "";
  return request<PaginatedResponse<Contract>>(`/api/v1/contracts${qs}`);
}

export function createContract(payload: Contract) {
  return request<Contract>("/api/v1/contracts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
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

export function uploadContracts(file: File): Promise<AsyncUploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return fetch(`${API_BASE_URL}/api/v1/contracts/upload`, {
    method: "POST",
    body: formData,
  }).then(async (res) => {
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Upload failed: ${res.statusText} - ${text}`);
    }
    return res.json();
  });
}

export function getUploadStatus(logId: number): Promise<UploadLog> {
  return fetch(`${API_BASE_URL}/api/v1/contracts/upload-logs/${logId}`).then((res) => {
    if (!res.ok) throw new Error("Failed to fetch upload status");
    return res.json();
  });
}

export function getUploadLogs(filters: UploadLogFilters = {}): Promise<PaginatedResponse<UploadLog>> {
  const query = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "" && v !== false) {
      query.append(k, String(v));
    }
  });
  const qs = query.toString() ? `?${query.toString()}` : "";
  return request<PaginatedResponse<UploadLog>>(`/api/v1/contracts/upload-logs${qs}`);
}

export function previewContractUpload(logId: number) {
  return request<{ columns: string[], rows: Record<string, any>[] }>(`/api/v1/contracts/upload-logs/${logId}/preview`);
}

export function updateContract(id: string, payload: Contract) {
  return request<Contract>(`/api/v1/contracts/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteContract(id: string): Promise<void> {
  return fetch(`${API_BASE_URL}/api/v1/contracts/${encodeURIComponent(id)}`, {
    method: "DELETE",
  }).then((res) => {
    if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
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
  SupplierCertSystem?: string | null;
  // Fields 7-9 – Recipient
  CertNumber?: string | null;
  RecipientName?: string | null;
  RecipientAddress?: string | null;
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
  return request<PaginatedResponse<Certificate>>(`/api/v1/certificates${qs}`);
}

export function createCertificate(payload: Certificate) {
  return request<Certificate>("/api/v1/certificates", {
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
  }).then((res) => {
    if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
  });
}

export function uploadCertificates(file: File): Promise<AsyncUploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return fetch(`${API_BASE_URL}/api/v1/certificates/upload`, {
    method: "POST",
    body: formData,
  }).then(async (res) => {
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Upload failed: ${res.statusText} - ${text}`);
    }
    return res.json();
  });
}

export function getCertificateUploadStatus(logId: number): Promise<UploadLog> {
  return fetch(`${API_BASE_URL}/api/v1/certificates/upload-logs/${logId}`).then((res) => {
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
  }).then(async (res) => {
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Delete failed: ${res.statusText} - ${text}`);
    }
    return res.json();
  });
}
