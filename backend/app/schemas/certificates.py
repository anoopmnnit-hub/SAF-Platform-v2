"""
app/schemas/certificates.py
------------------------------
Pydantic schemas for the Certificate domain — full 55-field ISCC PoS model.

Design notes:
- ``CertificateBase`` carries ALL 55 fields; new optional fields default to None.
- The original 10 required fields are kept required for backward compat.
- ``CertificateRead`` is used for API responses (from ORM); ``CertificateCreate``
  for POST/PUT request bodies.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel


class CertificateBase(BaseModel):
    # ── Required core (original 10 fields) ──────────────────────────────────
    CertificateID: str
    BatchNo: str
    CertifiedVolume: Decimal
    Feedstock: str
    Pathway: str
    GHGIntensity: Decimal
    CountryOfOrigin: str
    IssuingBody: str
    IssueDate: date
    FileLink: Optional[str] = None

    # ── Field 2 ─────────────────────────────────────────────────────────────
    DateOfIssuance: Optional[str] = None

    # ── Field 3 ─────────────────────────────────────────────────────────────
    ContractNumber: Optional[str] = None

    # ── Fields 4-6: Supplier ────────────────────────────────────────────────
    SupplierName: Optional[str] = None
    SupplierAddress: Optional[str] = None
    SupplierCountry: Optional[str] = None
    SupplierCertSystem: Optional[str] = None

    # ── Fields 7-9: Recipient ───────────────────────────────────────────────
    CertNumber: Optional[str] = None
    RecipientName: Optional[str] = None
    RecipientAddress: Optional[str] = None
    RecipientCountry: Optional[str] = None

    # ── Fields 10-12: Logistics ─────────────────────────────────────────────
    DispatchPointAddress: Optional[str] = None
    ReceivingPointAddress: Optional[str] = None
    DateOfDispatch: Optional[str] = None

    # ── Fields 13-18: Product & origin ──────────────────────────────────────
    ProductType: Optional[str] = None
    RawMaterialType: Optional[str] = None
    AdditionalInformation: Optional[str] = None
    CountryOfRawMaterialOrigin: Optional[str] = None
    CountryOfBiofuelProduction: Optional[str] = None
    StartDateOfBiofuelUse: Optional[str] = None

    # ── Fields 19-22: Quantity & energy ─────────────────────────────────────
    CertifiedQuantityMT: Optional[Decimal] = None
    CertifiedQuantityM3: Optional[Decimal] = None
    QuantitySource: Optional[str] = None        # 'mt' | 'm3' — which unit was in the PDF
    ConversionFactor: Optional[Decimal] = None  # e.g. 1.25 m3/mt
    EnergyContentMJ: Optional[Decimal] = None
    TotalGHGEmissions: Optional[Decimal] = None

    # ── Fields 23-33: Compliance checkboxes ─────────────────────────────────
    EUREDCompliant: Optional[str] = None
    ISCCCompliant: Optional[str] = None
    ChainOfCustody: Optional[str] = None
    ComplyWithArt29RED3: Optional[str] = None
    CultivatedAsIntermediateCrop: Optional[str] = None
    LowILUCRisk: Optional[str] = None
    MeetsDefinitionOfWaste: Optional[str] = None
    PermitNumberWaste: Optional[str] = None
    SupportForProduction: Optional[str] = None
    SupportScheme: Optional[str] = None
    DefaultRED3Applied: Optional[str] = None

    # ── Fields 34-42: GHG components ────────────────────────────────────────
    Eec: Optional[str] = None
    El: Optional[str] = None
    Ep: Optional[str] = None
    Etd: Optional[str] = None
    Eu: Optional[str] = None
    Esca: Optional[str] = None
    Eccs: Optional[str] = None
    Eccr: Optional[str] = None
    EUnit: Optional[str] = None

    # ── Fields 43-44 ────────────────────────────────────────────────────────
    ESCASavings: Optional[str] = None
    NUTS2Area: Optional[str] = None

    # ── Fields 45-46: Allocation ─────────────────────────────────────────────
    AllocatedToHeat: Optional[str] = None
    AllocatedToElectricity: Optional[str] = None

    # ── Fields 47-51: Sector flags ───────────────────────────────────────────
    Transport: Optional[str] = None
    ElectricityProduction: Optional[str] = None
    ElectricityOutermost: Optional[str] = None
    HeatingAndCooling: Optional[str] = None
    CoalSubstitution: Optional[str] = None

    # ── Fields 52-55: Certification flags ────────────────────────────────────
    FSS: Optional[str] = None
    EUDR: Optional[str] = None
    NonGMOFood: Optional[str] = None
    NonGMOTechnical: Optional[str] = None

    # ── Extended fields 56-58: Auto-derived / catchall ───────────────────────
    Others: Optional[str] = None  # any other relevant values GPT identified


class CertificateCreate(CertificateBase):
    """Request body schema for POST /certificates and PUT /certificates/{id}."""

    pass


class CertificateRead(CertificateBase):
    """Response schema — serialised from ORM model."""

    class Config:
        from_attributes = True
