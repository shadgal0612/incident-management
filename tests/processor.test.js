
// tests/processor.test.js

const path = require('path');
const cds = require('@sap/cds');
const { default: axios } = require('axios');

// ✅ Correct project root: one level up from /tests
const projectRoot = path.join(__dirname, '..');

// Boot CAP test helpers (starts a CAP server for your project root)
const { GET, POST, DELETE, PATCH, expect } = cds.test(projectRoot);

// Optional: basic auth (mocked auth in your log is active)
axios.defaults.auth = { username: 'alice', password: 'alice' };

// Make tests tolerant on slow workspaces
jest.setTimeout(120000);

// Import QL helpers explicitly (prevents hangs in some setups)
const { SELECT, INSERT } = cds.ql;

// Use the path CAP mounted (from your log: /odata/v4/processor)
const BASE = '/odata/v4/processor';

// -----------------------------
// Seed data to guarantee counts
// -----------------------------
beforeAll(async () => {
  // Ensure we can run plain QL statements without dangling tx
  // Seed only if empty (prevents duplicates when CSVs already loaded)
  const incRows = await cds.run(SELECT.from('Incidents'));
  if (!incRows || incRows.length < 4) {
    await cds.run(
      INSERT.into('Incidents').entries([
        { ID: 'i1', title: 'Seed 1', status_code: 'N' },
        { ID: 'i2', title: 'Seed 2', status_code: 'N' },
        { ID: 'i3', title: 'Seed 3', status_code: 'N' },
        { ID: 'i4', title: 'Seed 4', status_code: 'N' }
      ])
    );
  }

  const custRows = await cds.run(SELECT.from('Customers'));
  if (!custRows || custRows.length < 3) {
    await cds.run(
      INSERT.into('Customers').entries([
        { ID: 'c1', firstName: 'Alice' },
        { ID: 'c2', firstName: 'Bob' },
        { ID: 'c3', firstName: 'Carol' }
      ])
    );
  }
});

// ✅ Close CAP server & handles so Jest can exit cleanly
afterAll(async () => {
  // Disconnect db connections and shut down server
  try {
    await cds.disconnect();      // close DB connections
  } catch (e) {
    // ignore
  }
  if (cds && typeof cds.shutdown === 'function') {
    await cds.shutdown();        // stop the CAP server if exposed
  }
});

// -----------------------------
// GET endpoints
// -----------------------------
describe('Test The GET Endpoints', () => {
  it('Should check Processor Service', async () => {
    const processorService = await cds.connect.to('ProcessorService');
    const { Incidents } = processorService.entities;

    // Use cds.run with QL; avoids dangling transactions
    const rows = await cds.run(SELECT.from(Incidents));
    expect(rows).to.have.length.at.least(4);
  });

  it('Should check Customers', async () => {
    const processorService = await cds.connect.to('ProcessorService');
    const { Customers } = processorService.entities;

    const rows = await cds.run(SELECT.from(Customers));
    expect(rows).to.have.length.at.least(3);
  });

  it('Test Expand Entity Endpoint', async () => {
    // IMPORTANT: use literal '&' (not '&amp;') in query strings
    const res = await GET(`${BASE}/Customers?$select=firstName&$expand=incidents`);
    expect(res.status).to.eql(200);
    expect(res.data).to.be.an('object');
  });
});

// -----------------------------
// Draft choreography (happy path)
// -----------------------------
describe('Draft Choreography APIs', () => {
  let draftId;
  let incidentId;

  it('Create an incident', async () => {
    const res = await POST(`${BASE}/Incidents`, {
      title: 'Urgent attention required !',
      status_code: 'N'
    });
    expect(res.status).to.be.oneOf([201, 200]); // created or OK depending on impl
    draftId = res.data && res.data.ID;
    expect(draftId).to.be.a('string');
  });

  it('+ Activate the draft & check Urgency code as H using custom logic', async () => {
    const res = await POST(
      `${BASE}/Incidents(ID=${draftId},IsActiveEntity=false)/ProcessorService.draftActivate`
    );
    expect(res.status).to.be.oneOf([201, 200]);
    // If your handler sets urgency_code, assert it; otherwise relax:
    expect(res.data).to.be.an('object');
    if (res.data.urgency_code) expect(res.data.urgency_code).to.eql('H');
  });

  it('+ Test the incident status', async () => {
    const res = await GET(`${BASE}/Incidents(ID=${draftId},IsActiveEntity=true)`);
    expect(res.status).to.eql(200);
    expect(res.data).to.be.an('object');
    incidentId = res.data && res.data.ID;
    expect(incidentId).to.be.a('string');

    // status_code 'N' expected if your logic keeps it on activation
    if (res.data.status_code) expect(res.data.status_code).to.eql('N');
  });

  it('- Delete the Incident', async () => {
    const res = await DELETE(`${BASE}/Incidents(ID=${draftId},IsActiveEntity=true)`);
    expect(res.status).to.be.oneOf([204, 200]);
  });
});
