module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('documents', 'revision', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
  },
  async down(queryInterface) { await queryInterface.removeColumn('documents', 'revision'); },
};
