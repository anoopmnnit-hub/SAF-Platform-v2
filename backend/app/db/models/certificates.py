"""
Certificate ORM model — 55-field ISCC EU PoS / RED III schema.

All 55 fields extracted from the LLM prompt are persisted as nullable columns
so that partial extractions and manual entries are both supported.
The original 10 core columns are kept as-is for backward compat.
"""

from sqlalchemy import Column, String, Date, DECIMAL, Text

from app.db.base import Base


class Certificate(Base):
    __tablename__ = "certificates"

    # ── Core / primary identity (original columns — kept non-nullable) ──────
    CertificateID = Column(String, primary_key=True, index=True)  # PoS Number
    BatchNo = Column(String, index=True, nullable=False)  # Certificate Number
    CertifiedVolume = Column(DECIMAL, nullable=False)  # Certified Quantity (mt)
    Feedstock = Column(String, nullable=False)  # Raw Material Type
    Pathway = Column(String, nullable=False)  # Product Type
    GHGIntensity = Column(DECIMAL, nullable=False)  # Total GHG Emissions
    CountryOfOrigin = Column(String, nullable=False)  # Country of Raw Material Origin
    IssuingBody = Column(String, nullable=False)  # Supplier Certification System
    IssueDate = Column(Date, nullable=False)  # Date of Issuance
    FileLink = Column(String, nullable=True)

    # ── Field  2 — Issuance (PoS header) ────────────────────────────────────
    DateOfIssuance = Column(String, nullable=True)  # date as printed

    # ── Field  3 — Contract ──────────────────────────────────────────────────
    ContractNumber = Column(String, nullable=True)

    # ── Fields 4-6 — Supplier ───────────────────────────────────────────────
    SupplierName = Column(String, nullable=True)
    SupplierAddress = Column(Text, nullable=True)
    SupplierCountry = Column(String, nullable=True)   # derived by GPT from SupplierAddress
    SupplierCertSystem = Column(String, nullable=True)  # alias for IssuingBody

    # ── Fields 7-9 — Recipient ──────────────────────────────────────────────
    CertNumber = Column(String, nullable=True)  # Certificate Number
    RecipientName = Column(String, nullable=True)
    RecipientAddress = Column(Text, nullable=True)
    RecipientCountry = Column(String, nullable=True)   # derived by GPT from RecipientAddress

    # ── Fields 10-12 — Logistics ────────────────────────────────────────────
    DispatchPointAddress = Column(Text, nullable=True)
    ReceivingPointAddress = Column(Text, nullable=True)
    DateOfDispatch = Column(String, nullable=True)

    # ── Fields 13-18 — Product & origin ─────────────────────────────────────
    ProductType = Column(String, nullable=True)
    RawMaterialType = Column(String, nullable=True)
    AdditionalInformation = Column(Text, nullable=True)
    CountryOfRawMaterialOrigin = Column(String, nullable=True)
    CountryOfBiofuelProduction = Column(String, nullable=True)
    StartDateOfBiofuelUse = Column(String, nullable=True)

    # ── Fields 19-22 — Quantity & energy ────────────────────────────────────
    CertifiedQuantityMT = Column(DECIMAL, nullable=True)  # Certified Quantity (mt)
    CertifiedQuantityM3 = Column(DECIMAL, nullable=True)  # Certified Quantity (m3)
    # Which unit came directly from the PDF ('mt' or 'm3'); the other was calculated
    QuantitySource = Column(String, nullable=True)        # 'mt' | 'm3'
    ConversionFactor = Column(DECIMAL, nullable=True)     # e.g. 1.25 (m3/mt for SAF)
    EnergyContentMJ = Column(DECIMAL, nullable=True)
    TotalGHGEmissions = Column(DECIMAL, nullable=True)  # gCO2eq/MJ

    # ── Fields 23-33 — Compliance checkboxes ────────────────────────────────
    EUREDCompliant = Column(String, nullable=True)  # Yes/No/""
    ISCCCompliant = Column(String, nullable=True)
    ChainOfCustody = Column(String, nullable=True)
    ComplyWithArt29RED3 = Column(String, nullable=True)
    CultivatedAsIntermediateCrop = Column(String, nullable=True)
    LowILUCRisk = Column(String, nullable=True)
    MeetsDefinitionOfWaste = Column(String, nullable=True)
    PermitNumberWaste = Column(String, nullable=True)
    SupportForProduction = Column(String, nullable=True)
    SupportScheme = Column(String, nullable=True)
    DefaultRED3Applied = Column(String, nullable=True)

    # ── Fields 34-42 — GHG components ───────────────────────────────────────
    Eec = Column(String, nullable=True)
    El = Column(String, nullable=True)
    Ep = Column(String, nullable=True)
    Etd = Column(String, nullable=True)
    Eu = Column(String, nullable=True)
    Esca = Column(String, nullable=True)
    Eccs = Column(String, nullable=True)
    Eccr = Column(String, nullable=True)
    EUnit = Column(String, nullable=True)

    # ── Fields 43-44 — Savings & geography ──────────────────────────────────
    ESCASavings = Column(String, nullable=True)
    NUTS2Area = Column(String, nullable=True)

    # ── Fields 45-46 — Allocation ───────────────────────────────────────────
    AllocatedToHeat = Column(String, nullable=True)
    AllocatedToElectricity = Column(String, nullable=True)

    # ── Fields 47-51 — Sector flags ─────────────────────────────────────────
    Transport = Column(String, nullable=True)
    ElectricityProduction = Column(String, nullable=True)
    ElectricityOutermost = Column(String, nullable=True)
    HeatingAndCooling = Column(String, nullable=True)
    CoalSubstitution = Column(String, nullable=True)

    # ── Fields 52-55 — Certification flags ──────────────────────────────────
    FSS = Column(String, nullable=True)
    EUDR = Column(String, nullable=True)
    NonGMOFood = Column(String, nullable=True)
    NonGMOTechnical = Column(String, nullable=True)

    # ── Extended fields 56-58 — Auto-derived / catchall ─────────────────────
    Others = Column(Text, nullable=True)  # any other relevant fields GPT identifies
