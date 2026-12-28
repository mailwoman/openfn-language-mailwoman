/**
 * OpenFn workflow example: KoboToolbox household intake -> Mailwoman -> DHIS2 Tracked Entity.
 *
 * In an OpenFn Lightning workflow, step 1 fetches submissions with `@openfn/language-kobotoolbox`,
 * this step normalizes and geocodes the free-text address against a self-hosted Mailwoman server
 * without sending patient PII to third-party SaaS geocoders, and step 3 posts the resulting
 * `state.data` payload to DHIS2 with `@openfn/language-dhis2` (`create('trackedEntityInstances', ...)`).
 *
 * Run locally against a Mailwoman server (`mailwoman serve`, default http://localhost:9895):
 *   MAILWOMAN_BASE_URL=http://localhost:9895 node examples/kobo-to-dhis2.js
 */

import {
  as,
  execute,
  fn,
  fnIf,
  geocode,
  reverse,
  standardize,
} from '../dist/index.js';

/**
 * Builds the OpenFn job pipeline for enriching a KoboToolbox submission into a DHIS2
 * Tracked Entity payload.
 */
export function buildKoboToDhis2Job() {
  return execute(
    // 1. Standardize the free-text address captured in KoboToolbox.
    as(
      'standardizedAddress',
      standardize(
        (state) => state.data.household_address,
        (state) => ({
          country: state.data.country_iso2,
          postal_standard: 'national',
          input_mode: 'freeform',
        }),
      ),
    ),

    // 2. Geocode the standardized single-line address to WGS-84 coordinates.
    as(
      'geocodedAddress',
      geocode((state) => state.standardizedAddress.single_line, {
        include_tree: false,
        include_positions: true,
      }),
    ),

    // 3. If the field enumerator recorded a GPS fix in KoboToolbox, reverse-geocode it
    //    to verify the administrative hierarchy (district / locality) offline.
    fnIf(
      (state) =>
        typeof state.data.gps_lat === 'number' &&
        typeof state.data.gps_lon === 'number',
      as(
        'gpsAdmin',
        reverse(
          (state) => state.data.gps_lat,
          (state) => state.data.gps_lon,
          { layers: ['admin'] },
        ),
      ),
    ),

    // 4. Assemble the DHIS2 Tracked Entity payload for the next workflow step
    //    (`@openfn/language-dhis2`).
    fn((state) => {
      const submission = state.data;
      const standardized = state.standardizedAddress;
      const geocoded = state.geocodedAddress;
      const gpsAdmin = state.gpsAdmin ?? null;

      const lat = geocoded.lat ?? submission.gps_lat ?? null;
      const lon = geocoded.lon ?? submission.gps_lon ?? null;

      const trackedEntity = {
        trackedEntityType: 'nEenWmSyUEp',
        orgUnit: submission.dhis2_org_unit,
        geometry:
          lat != null && lon != null
            ? { type: 'Point', coordinates: [lon, lat] }
            : undefined,
        attributes: [
          { attribute: 'w75KJ2mc4zz', value: submission.patient_given_name },
          { attribute: 'zDhUuAYrxNC', value: submission.patient_family_name },
          { attribute: 'VqEFza8wbwA', value: standardized.single_line },
          {
            attribute: 'mailwoman_country',
            value: standardized.countryCode ?? submission.country_iso2,
          },
          {
            attribute: 'mailwoman_resolution_tier',
            value: geocoded.resolution_tier,
          },
          ...(gpsAdmin?.formatted
            ? [{ attribute: 'gps_admin_hierarchy', value: gpsAdmin.formatted }]
            : []),
        ],
      };

      return {
        ...state,
        data: trackedEntity,
        references: [...state.references, submission],
      };
    }),
  );
}

// Execute when invoked directly from Node.
if (import.meta.url === `file://${process.argv[1]}`) {
  const sampleKoboState = {
    configuration: {
      baseUrl: process.env.MAILWOMAN_BASE_URL ?? 'http://localhost:9895',
      apiKey: process.env.MAILWOMAN_API_KEY,
    },
    data: {
      _id: 94821,
      dhis2_org_unit: 'DiszpKrYNg8',
      patient_given_name: 'Amina',
      patient_family_name: 'Ochieng',
      household_address: 'Plot 14 Kenyatta Ave, Nairobi, Kenya',
      country_iso2: 'KE',
      gps_lat: -1.2841,
      gps_lon: 36.8219,
    },
  };

  const result = await buildKoboToDhis2Job()(sampleKoboState);
  console.log(JSON.stringify(result.data, null, 2));
}
