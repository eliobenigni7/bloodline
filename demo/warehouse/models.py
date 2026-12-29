"""Shipments as depositors send them to us and as we give them back."""

from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, field_validator

# Site code -> still open. Closed sites stay here because old shipments refer to them.
SITES = {"PD1": False, "VR2": True}


class Service(StrEnum):
    ECO = "ECO"  # economy, 3 to 5 working days
    PRI = "PRI"  # priority, next working day
    SDV = "SDV"  # same day with our own van, Verona and suburbs only


# Euros with a dot and always two decimals, as text: "1250.00"
Amount = Annotated[str, Field(pattern=r"^(0|[1-9]\d*)\.\d{2}$", examples=["1250.00"])]

Kilograms = Annotated[
    Decimal,
    Field(gt=0, max_digits=8, decimal_places=3),
    PlainSerializer(float, return_type=float, when_used="json"),
]


class Inbound(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Consignee(Inbound):
    """Where the goods go and who takes them in."""

    name: str = Field(
        min_length=3,
        max_length=70,
        description="Person who receives the goods, surname first as on our labels.",
        examples=["Bianchi Marta"],
    )
    company_name: str | None = Field(None, min_length=1, max_length=60, description="If delivered to a business.")
    address: str = Field(
        min_length=3, max_length=75, description="Street and number on one line.", examples=["Via Mazzini 14/B"]
    )
    address_extra: str | None = Field(None, min_length=1, max_length=60, description="Staircase, floor, c/o.")
    postcode: str = Field(pattern=r"^\d{4,5}$")
    town: str = Field(min_length=1, max_length=60)
    district: str | None = Field(None, pattern=r"^[A-Z]{2}$", description="Italian province code, e.g. VR.")
    country: Literal["ITA", "FRA", "DEU", "AUT", "ESP"] = Field(description="ISO 3166-1 alpha-3.")
    phone: str | None = Field(None, pattern=r"^\+\d{8,15}$", description="The driver calls it if nobody answers.")
    email: str | None = Field(
        None, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=100, description="Gets the tracking link."
    )


class DeclaredValue(Inbound):
    """What the goods were sold for: VAT included, net of discounts, transport left out.

    It is the sum the insurance pays back if the shipment is lost.
    """

    amount: Amount
    currency: Literal["EUR"]


class PackingRow(Inbound):
    article_code: str = Field(
        pattern=r"^[A-Z0-9][A-Z0-9-]{2,19}$",
        description="The depositor's article code, as on the shelf label.",
        examples=["LMP-0042"],
    )
    description: str = Field(min_length=1, max_length=80)
    pieces: int = Field(ge=1, le=999, strict=True)
    weight_kg: Kilograms = Field(description="Weight of the whole row, all pieces together.", examples=[2.45])


class ShipmentIn(Inbound):
    """A shipment to prepare."""

    client_reference: str = Field(
        pattern=r"^[A-Z0-9][A-Z0-9/-]{2,19}$",
        description="Reference known to the person who receives the goods. Printed on the label.",
    )
    site_code: str = Field(description="Our site the goods leave from.")
    service: Service
    release_date: str = Field(
        pattern=r"^\d{2}/\d{2}/\d{4}$",
        description="Day the sale was settled and the goods could leave, dd/mm/yyyy on the Italian calendar.",
        examples=["31/01/2026"],
    )
    consignee: Consignee
    rows: list[PackingRow] = Field(min_length=1, max_length=100)
    declared_value: DeclaredValue
    cash_on_delivery: Amount | None = Field(
        None, description="Euros the driver has to collect at the door. Left out when the goods are already paid."
    )
    carrier_account: str | None = Field(
        None,
        pattern=r"^\d{6,10}$",
        description="The depositor's own contract number with the carrier. Left out, the goods travel on ours.",
    )
    driver_notes: str | None = Field(None, min_length=1, max_length=140, description="Shown on the driver's handheld.")

    @field_validator("site_code")
    @classmethod
    def site_must_be_open(cls, value: str) -> str:
        if value not in SITES:
            raise ValueError(f"unknown site {value}")
        if not SITES[value]:
            raise ValueError(f"site {value} is closed")
        return value

    @field_validator("release_date")
    @classmethod
    def date_must_exist(cls, value: str) -> str:
        datetime.strptime(value, "%d/%m/%Y")
        return value


class Shipment(ShipmentIn):
    """A shipment as stored."""

    id: int
    status: Literal["to_prepare", "shipped"]
    received_at: str
