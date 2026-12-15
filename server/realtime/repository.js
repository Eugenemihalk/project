const { Document } = require('../models');
module.exports = {
  async get(id) { return Document.findByPk(id, { raw: true }); },
  async save(id, revision, data) {
    // Compare and increment in one SQL UPDATE: two writers cannot accept the same revision.
    const [count, rows] = await Document.update({ ...data, revision: revision + 1 }, {
      where: { id, revision }, returning: true,
    });
    return count ? rows[0].toJSON() : null;
  },
};
