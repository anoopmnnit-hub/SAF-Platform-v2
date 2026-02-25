const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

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

export function getDeliveries() {
  return request<Delivery[]>("/api/v1/deliveries");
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

export function getContracts() {
  return request<Contract[]>("/api/v1/contracts");
}

export function createContract(payload: Contract) {
  return request<Contract>("/api/v1/contracts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function uploadContracts(file: File): Promise<{ message: string }> {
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
}

export function getCertificates() {
  return request<Certificate[]>("/api/v1/certificates");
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

