"""
app/utils/geo_utils.py
-----------------------
Shared helpers for geographic name normalisation and airport IATA mapping.
These are pure-function utilities consumed by services and repositories.
"""

from __future__ import annotations

# ---------------------------------------------------------------------------
# Country name normalisation
# Input: informal / partial country names that models sometimes emit
# Output: ISO-standard English country name
# ---------------------------------------------------------------------------

_COUNTRY_ALIASES: dict[str, str] = {
    # UK variants
    "great britain": "United Kingdom",
    "gb": "United Kingdom",
    "uk": "United Kingdom",
    "england": "United Kingdom",
    "scotland": "United Kingdom",
    "wales": "United Kingdom",
    "northern ireland": "United Kingdom",
    "britain": "United Kingdom",
    "u.k.": "United Kingdom",
    "u.k": "United Kingdom",

    # USA variants
    "usa": "United States",
    "u.s.a.": "United States",
    "u.s.a": "United States",
    "u.s.": "United States",
    "united states of america": "United States",
    "america": "United States",

    # Common informal/short forms
    "uae": "United Arab Emirates",
    "drc": "Democratic Republic of the Congo",
    "south korea": "Korea, Republic of",
    "north korea": "Korea, Democratic People's Republic of",
    "czech republic": "Czechia",
    "holland": "Netherlands",
    "the netherlands": "Netherlands",
    "ivory coast": "Côte d'Ivoire",
    "laos": "Lao People's Democratic Republic",
    "iran": "Iran, Islamic Republic of",
    "syria": "Syrian Arab Republic",
    "tanzania": "Tanzania, United Republic of",
    "bolivia": "Bolivia, Plurinational State of",
    "venezuela": "Venezuela, Bolivarian Republic of",
    "russia": "Russian Federation",
    "turkey": "Türkiye",

    # Abbreviations
    "de": "Germany",
    "fr": "France",
    "nl": "Netherlands",
    "be": "Belgium",
    "at": "Austria",
    "ch": "Switzerland",
    "se": "Sweden",
    "no": "Norway",
    "dk": "Denmark",
    "fi": "Finland",
    "pl": "Poland",
    "pt": "Portugal",
    "es": "Spain",
    "it": "Italy",
    "ie": "Ireland",
}


def normalize_country(raw: str | None) -> str:
    """
    Map an informal or abbreviated country name to its standard English form.
    Returns "Unknown" for placeholder values like 'N/A' or 'None'.
    """
    if not raw:
        return "Unknown"
    
    cleaned = raw.strip()
    if cleaned.lower() in ["n/a", "none", "null", "undefined", "???"]:
        return "Unknown"
        
    normalised = _COUNTRY_ALIASES.get(cleaned.lower())
    if normalised:
        return normalised
    # Title-case as a minimum cleanup
    return cleaned.title() if cleaned.isupper() else cleaned


# ---------------------------------------------------------------------------
# IATA airport lookup
# Key: lowercase substring that reliably appears in the ReceivingPointAddress
# stored on Certificate records.
# Value: { "code": "LHR", "name": "London Heathrow Airport" }
# ---------------------------------------------------------------------------

_AIRPORT_PATTERNS: list[tuple[str, str, str]] = [
    # (substring to search for in address,  IATA code,  full name)
    ("luton",               "LTN", "London Luton Airport"),
    ("heathrow",            "LHR", "London Heathrow Airport"),
    ("gatwick",             "LGW", "London Gatwick Airport"),
    ("stansted",            "STN", "London Stansted Airport"),
    ("london city",         "LCY", "London City Airport"),
    ("amsterdam",           "AMS", "Amsterdam Schiphol Airport"),
    ("schiphol",            "AMS", "Amsterdam Schiphol Airport"),
    ("frankfurt",           "FRA", "Frankfurt Airport"),
    ("paris cdg",           "CDG", "Paris Charles de Gaulle Airport"),
    ("paris charles",       "CDG", "Paris Charles de Gaulle Airport"),
    ("paris orly",          "ORY", "Paris Orly Airport"),
    ("madrid",              "MAD", "Adolfo Suárez Madrid–Barajas Airport"),
    ("barajas",             "MAD", "Adolfo Suárez Madrid–Barajas Airport"),
    ("barcelona",           "BCN", "Barcelona–El Prat Airport"),
    ("rome",                "FCO", "Leonardo da Vinci–Fiumicino Airport"),
    ("fiumicino",           "FCO", "Leonardo da Vinci–Fiumicino Airport"),
    ("milan malpensa",      "MXP", "Milan Malpensa Airport"),
    ("zurich",              "ZRH", "Zurich Airport"),
    ("vienna",              "VIE", "Vienna International Airport"),
    ("brussels",            "BRU", "Brussels Airport"),
    ("munich",              "MUC", "Munich Airport"),
    ("düsseldorf",          "DUS", "Düsseldorf Airport"),
    ("dusseldorf",          "DUS", "Düsseldorf Airport"),
    ("hamburg",             "HAM", "Hamburg Airport"),
    ("berlin",              "BER", "Berlin Brandenburg Airport"),
    ("stockholm arlanda",   "ARN", "Stockholm Arlanda Airport"),
    ("oslo",                "OSL", "Oslo Gardermoen Airport"),
    ("copenhagen",          "CPH", "Copenhagen Airport"),
    ("helsinki",            "HEL", "Helsinki-Vantaa Airport"),
    ("lisbon",              "LIS", "Lisbon Humberto Delgado Airport"),
    ("athens",              "ATH", "Athens Eleftherios Venizelos Airport"),
    ("warsaw",              "WAW", "Warsaw Chopin Airport"),
    ("budapest",            "BUD", "Budapest Ferenc Liszt Airport"),
    ("dublin",              "DUB", "Dublin Airport"),
    ("edinburgh",           "EDI", "Edinburgh Airport"),
    ("manchester",          "MAN", "Manchester Airport"),
    ("birmingham",          "BHX", "Birmingham Airport"),
    ("new york jfk",        "JFK", "John F. Kennedy International Airport"),
    ("john f. kennedy",     "JFK", "John F. Kennedy International Airport"),
    ("los angeles",         "LAX", "Los Angeles International Airport"),
    ("chicago o'hare",      "ORD", "Chicago O'Hare International Airport"),
    ("dubai",               "DXB", "Dubai International Airport"),
    ("singapore",           "SIN", "Singapore Changi Airport"),
    ("hong kong",           "HKG", "Hong Kong International Airport"),
    ("tokyo haneda",        "HND", "Tokyo Haneda Airport"),
    ("narita",              "NRT", "Tokyo Narita International Airport"),
    ("sydney",              "SYD", "Sydney Kingsford Smith Airport"),
    ("johannesburg",        "JNB", "O.R. Tambo International Airport"),
    ("sao paulo guarulhos", "GRU", "São Paulo/Guarulhos International Airport"),
    ("hannover",            "HAJ", "Hannover Airport"),
]


def address_to_iata(address: str | None) -> tuple[str, str]:
    """
    Attempt to derive an IATA code and airport name from a free-text address.

    Returns
    -------
    tuple[str, str]
        (iata_code, airport_name)  e.g. ("LHR", "London Heathrow Airport")
        Falls back to ("???", address[:40]) when not matched.
    """
    if not address or address.strip().lower() in ["n/a", "none", "null", "undefined"]:
        return ("???", "Unknown Location")

    addr_lower = address.lower()
    for substring, code, name in _AIRPORT_PATTERNS:
        if substring in addr_lower:
            return (code, name)

    # No match — return a truncated version of the address
    short = address.strip().replace("\n", ", ")[:50]
    return ("???", short)


def iata_display(code: str, name: str) -> str:
    """Return a consistent display string: 'LHR - London Heathrow Airport'."""
    return f"{code} - {name}"
