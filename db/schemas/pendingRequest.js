const path = require('path');
const { mongoose } = require(path.join(global.__basedir, 'db/db.js'));

// Join requests with warns to pend
const pendingRequestSchema = new mongoose.Schema({
    userId: { type: String, required: true },
    groupId: { type: String, required: true },
    signature: { type: String, required: true },
}, { timestamps: true });

pendingRequestSchema.index({ userId: 1, groupId: 1 }, { unique: true });

module.exports = mongoose.models.PendingRequest || mongoose.model('PendingRequest', pendingRequestSchema);