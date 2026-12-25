"""Doctor-reviewed clinical validation configuration placeholders.

No plausible ranges or MUAC eligibility rules are active until a doctor supplies
and approves the project-specific values.
"""

OBSERVATION_VALUE_RANGES: dict[str, dict[str, float | None]] = {
    "pulse": {"minimum": None, "maximum": None},
    "spo2": {"minimum": None, "maximum": None},
    "temperature": {"minimum": None, "maximum": None},
    "glucose": {"minimum": None, "maximum": None},
    "muac": {"minimum": None, "maximum": None},
    "blood_pressure": {
        "systolic_minimum": None,
        "systolic_maximum": None,
        "diastolic_minimum": None,
        "diastolic_maximum": None,
    },
}
OBSERVATION_UNITS: dict[str, tuple[str, ...] | None] = {
    "pulse": None,
    "spo2": None,
    "temperature": None,
    "glucose": None,
    "muac": None,
    "blood_pressure": None,
}

# TODO: A doctor must review and enter plausible ranges and approved units for each observation.
# These None values mean application validation must not invent a threshold.

MUAC_ELIGIBILITY: dict[str, int | bool | None] = {
    "minimum_age_years": None,
    "maximum_age_years": None,
    "pregnancy_eligible": None,
}

# TODO: A doctor must define MUAC age range and pregnancy eligibility before MUAC
# eligibility can be evaluated. Do not hard-code an age or pregnancy rule here.

BLOOD_PRESSURE_ENABLED: bool | None = None
# TODO: Confirm whether blood pressure is in scope and approve its schema/ranges.
