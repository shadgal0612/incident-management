
const cds = require('@sap/cds')

class ProcessorService extends cds.ApplicationService {
  /** Register custom event handlers */
  init() {

    // On CREATE: adjust urgency based on title
    this.before('CREATE', 'Incidents', (req) => this.changeUrgencyDueToSubject(req.data))

    // On UPDATE: block updates for closed incidents
    this.before('UPDATE', 'Incidents', (req) => this.onUpdate(req))

    return super.init()
  }

  /** Set high urgency if title contains "urgent" (case-insensitive) */
  changeUrgencyDueToSubject(data) {
    const hasUrgent = !!data.title && /urgent/i.test(data.title)
    if (hasUrgent) {
      data.urgency_code = 'H'
    }
  }

  /** Custom validation: prevent modifying closed incidents */
  async onUpdate(req) {
    // Use your entity name explicitly instead of req.subject
    const { Incidents } = cds.entities

    // Identify the record being updated. Adjust key field ('ID') to match your model.
    const id = req.data.ID || req.data.Id || req.data.incident_ID

    if (!id) {
      // If the key isn't present, fail early to avoid updating blindly
      return req.reject(400, 'Missing incident identifier in update payload.')
    }

    // Transaction-safe SELECT
    const tx = cds.transaction(req)

    // Adjust the status field name to match your model:
    // e.g., 'status_code' or 'status.code' (composition/association)
    // The snippet below assumes a simple scalar 'status_code'
    const incident = await tx.run(
      SELECT.one.from(Incidents).columns('status_code').where({ ID: id })
    )

    if (!incident) {
      return req.reject(404, `Incident ${id} not found.`)
    }

    // If you actually store 'status.code' through an association, use:
    // const incident = await tx.run(
    //   SELECT.one.from(Incidents).columns('status.code as status_code').where({ ID: id })
    // )

    if (incident.status_code === 'C') {
      return req.reject(400, `Can't modify a closed incident!`)
    }
  }
}

module.exports = { ProcessorService }
``
