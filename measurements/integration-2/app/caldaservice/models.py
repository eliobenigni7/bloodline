"""Data exchanged by the work report API."""

from datetime import datetime, timezone
from typing import Annotated, Literal

from pydantic import AfterValidator, AwareDatetime, BaseModel, Field, model_validator

# Amount in euro, VAT excluded unless the field says otherwise, two decimals.
Euro = Annotated[float, Field(ge=0), AfterValidator(lambda v: round(v, 2))]


def _utc_minute(value: datetime) -> datetime:
    return value.astimezone(timezone.utc).replace(second=0, microsecond=0)


# The tablets send whatever offset they are set to; we keep UTC, to the minute.
UtcMinute = Annotated[AwareDatetime, AfterValidator(_utc_minute)]

JobType = Literal[
    "installation",    # new boiler or heat pump put in
    "annual_service",  # scheduled yearly check and cleaning
    "breakdown",       # repair after a customer call
    "warranty",        # repair under the manufacturer's guarantee: the customer pays nothing
]

VatRegime = Literal[
    "ordinary",        # 22%
    "reduced",         # 10%, work on private homes
    "reverse_charge",  # the customer, a building firm, accounts for the VAT
]


class Address(BaseModel):
    street: str = Field(min_length=1, max_length=60)
    house_number: str = Field(min_length=1, max_length=10)
    postal_code: str = Field(pattern=r"^\d{5}$")
    town: str = Field(min_length=1, max_length=40)


class Customer(BaseModel):
    code: str = Field(pattern=r"^C\d{5}$", description="Our customer card number")
    given_name: str = Field(min_length=1, max_length=40)
    family_name: str = Field(min_length=1, max_length=40)
    fiscal_code: str | None = Field(None, pattern=r"^[A-Z0-9]{16}$")
    phone: str | None = None
    email: str | None = None
    home: Address = Field(description="Where the customer lives and gets letters and bills")


class Technician(BaseModel):
    badge: str = Field(min_length=1)
    full_name: str = Field(min_length=1)
    hourly_cost: Euro = Field(description="What an hour of this person costs us; internal")


class Part(BaseModel):
    sku: str = Field(min_length=1, max_length=20, description="Code in our van stock")
    name: str = Field(min_length=1, max_length=80)
    qty: float = Field(gt=0, description="Pieces, or metres for pipe and cable; up to 2 decimals")
    purchase_price: Euro | None = Field(None, description="What we paid for one unit")
    list_price: Euro = Field(description="Price of one unit to the customer, before discount")
    discount: float | None = Field(
        None, ge=0, le=1, description="Fraction off the list price, whole hundredths: 0.15 is 15%"
    )


class WorkReportIn(BaseModel):
    """What the technician fills in on the tablet when the job is over."""

    job_type: JobType
    customer: Customer
    site: Address | None = Field(None, description="Where the appliance is, if not at the customer's home")
    appliance_serial: str | None = None
    call_ref: str | None = Field(None, description="Ticket number of our call centre")
    customer_order_no: str | None = Field(
        None, max_length=30, description="Order number the customer gave us for this job"
    )
    technician: Technician
    started_at: UtcMinute = Field(description="Arrival, UTC")
    finished_at: UtcMinute = Field(description="Departure, UTC")
    break_minutes: int = Field(0, ge=0, description="Pauses between arrival and departure, not charged")
    labour_rate: Euro = Field(description="Price of one hour of work to the customer")
    callout_fee: Euro | None = Field(None, description="Fixed charge for coming out; missing if waived")
    parts: list[Part] = []
    vat_regime: VatRegime
    payment_days: int = Field(
        ge=0, le=120, description="Days the customer has to pay, from the day the job finished"
    )
    notes: str | None = None

    @model_validator(mode="after")
    def _check_times(self):
        minutes = (self.finished_at - self.started_at).total_seconds() / 60
        if minutes <= self.break_minutes:
            raise ValueError("finished_at must leave some working time after started_at and breaks")
        return self


class WorkReport(WorkReportIn):
    """A completed job, as filed. Never changed afterwards."""

    id: int
    report_no: str = Field(description="Number printed on the customer's copy, e.g. RI-2026-00042")
    filed_at: datetime = Field(description="When the tablet uploaded the report, UTC; can be days later")
    parts_total: Euro = Field(description="Parts at list price, before discounts")
    amount_due: Euro = Field(description="What the customer has to pay in the end, VAT included")
