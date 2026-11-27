# 3. Temporal for dates and time zones

Status: accepted 2026-11-18

Events are stored as UTC instants (`timestamptz`) plus an IANA `time_zone`, entered as wall-clock times in that zone and shown in both the Event's zone and the viewer's. We use the Temporal API through `temporal-polyfill`, imported everywhere (Workers, browser, tests) so there is one API until every target ships Temporal natively; then the import goes. `date-fns-tz` was the alternative, but it wraps `Date`, the API Temporal replaces.
