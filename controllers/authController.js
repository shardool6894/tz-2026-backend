const User = require('../models/User');
const { buildParticipantIdentities } = require('../utils/participantIdentity');
const { toPublicUser } = require('../utils/publicUser');
const bcrypt = require('bcryptjs');
const { signAccessToken } = require('../utils/tokens');
const mongoose = require('mongoose');
const Event = require('../models/Event');
const { isNitwEmail, validateUploads } = require('../middleware/registrationChecks');

// bcrypt hash of a random string nobody knows; only used to equalise login timing.
const DUMMY_HASH = '$2b$10$0/q4UrMDA32vsFqT/IZvdO7L03syTWDaVgX2j454FyO4yyVUt/Bkq';

// Comfortably above the real event count (~47); stops a single registration from driving an
// unbounded $in query over the events collection.
const MAX_EVENTS_PER_REQUEST = 60;


// Register
const register = async (req, res) => {
    try {
        const {
            name,
            gender: rawGender,
            collegeName,
            rollNumber,
            accommodation,
            needAccommodation,
            needAccomodation,
            registrationType = 'individual',
            teamMembers = [],
            events = [],
            idDocumentUrl = null,
            paymentScreenshotUrl = null
        } = req.body || {};
        const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const memberList = registrationType === 'team' && Array.isArray(teamMembers) ? teamMembers : [];
        const requiresPayment =
            !isNitwEmail(email) || memberList.some((member) => member?.studentType !== 'nitw');
        const rawTransactionId = typeof req.body?.transactionId === 'string'
            ? req.body.transactionId.trim().toUpperCase()
            : '';
        const transactionId = requiresPayment && rawTransactionId ? rawTransactionId : undefined;

        // Validation
        if (!name || !email) {
            return res.status(400).json({ message: "Name and email are required" });
        }
        const uploadError = validateUploads({ email, idDocumentUrl, paymentScreenshotUrl, transactionId, requiresPayment });
        if (uploadError) {
            return res.status(400).json({ message: uploadError });
        }

        if (transactionId) {
            if (!/^[A-Z0-9/_-]{6,64}$/.test(transactionId)) {
                return res.status(400).json({ message: "A valid transaction ID / UTR is required" });
            }
            const existingTransaction = await User.findOne({ transactionId });
            if (existingTransaction) {
                return res.status(409).json({
                    message: "This transaction ID has already been used for another registration.",
                    code: "DUPLICATE_TRANSACTION_ID"
                });
            }
        }

        // Check if email already exists
        const exist = await User.findOne({ email });
        if (exist) {
            return res.status(400).json({ message: "Email already registered" });
        }

        // Validate team registration (total 1-4 members: Lead + 0-3 teammates)
        if (registrationType === 'team') {
            if (!Array.isArray(teamMembers) || teamMembers.length < 1) {
                return res.status(400).json({ 
                    message: "Team registration requires at least 1 additional member" 
                });
            }
            // Max 3 additional members + 1 lead = 4 members total
            if (teamMembers.length > 3) {
                return res.status(400).json({ 
                    message: "Maximum team size is 4 members (including leader)" 
                });
            }
            // Validate each team member has a name
            const invalidMembers = teamMembers.filter(member => !member || typeof member.name !== 'string' || !member.name.trim());
            if (invalidMembers.length > 0) {
                return res.status(400).json({ 
                    message: "All team members must have a name" 
                });
            }
        }

        // Normalize accommodation booleans for each team member
        const sanitizedTeamMembers = (registrationType === 'team' ? teamMembers : []).map(member => ({
            ...member,
            name: member.name?.trim(),
            accommodation: Boolean(member.accommodation || member.needAccommodation || member.needAccomodation),
            needAccommodation: Boolean(member.accommodation || member.needAccommodation || member.needAccomodation),
        }));

        const identities = buildParticipantIdentities({
            email, 
            rollNumber, 
            teamMembers: sanitizedTeamMembers,
        });

        // Ensure accommodation flags are preserved if buildParticipantIdentities strips custom properties
        if (Array.isArray(identities.teamMembers)) {
            identities.teamMembers = identities.teamMembers.map((m, idx) => ({
                ...m,
                accommodation: sanitizedTeamMembers[idx]?.accommodation || false,
                needAccommodation: sanitizedTeamMembers[idx]?.needAccommodation || false,
            }));
        }

        if (Array.isArray(events) && events.length > MAX_EVENTS_PER_REQUEST) {
            return res.status(400).json({ message: `Select at most ${MAX_EVENTS_PER_REQUEST} events at a time` });
        }
        const eventIds = [...new Set((Array.isArray(events) ? events : []).map(String))];
        // Events are optional at registration; users can add them later from their profile
        if (!eventIds.every((id) => mongoose.Types.ObjectId.isValid(id))) {
            return res.status(400).json({ message: "One or more selected events are invalid" });
        }
        if (eventIds.length > 0) {
            // mongoose.trusted() marks this $in as developer-written, not user input: with
            // sanitizeFilter on, every operator clause is cast-rejected otherwise, even ones the
            // code itself constructs from already-validated ObjectId strings.
            const validCount = await Event.countDocuments({ _id: mongoose.trusted({ $in: eventIds }), registrationOpen: true });
            if (validCount !== eventIds.length) {
                return res.status(400).json({ message: "One or more selected events are invalid or closed" });
            }
        }

        // Registration is Google-only (email verified by requireGoogleRegistration), so no password is stored.
        const accommodationBool =
            accommodation === true || accommodation === 'true' || accommodation === '1' || accommodation === 1 ||
            needAccommodation === true || needAccommodation === 'true' || needAccommodation === '1' || needAccommodation === 1 ||
            needAccomodation === true || needAccomodation === 'true' || needAccomodation === '1' || needAccomodation === 1;
        const role = 'user';

        // Prepare user payload
        const gender = typeof rawGender === 'string' ? rawGender.trim().toLowerCase() : '';
        const userPayload = {
            name,
            gender: ['male', 'female', 'other'].includes(gender) ? gender : undefined,
            email,
            roles: role,
            collegeName: collegeName || undefined,
            accommodation: accommodationBool,
            needAccommodation: accommodationBool,
            registrationType,
            ...identities,
            events: eventIds,
            idDocumentUrl,
            paymentScreenshotUrl: requiresPayment ? paymentScreenshotUrl : null,
            ...(transactionId ? { transactionId } : {}),
        };

        // Create user with retry logic for ID collision
        let user;
        for (let attempt = 0; attempt < 5; attempt++) {
            try {
                user = await User.create(userPayload);
                break;
            } catch (error) {
                const conflictingId = error.keyValue?.participantIds;
                const externalIds = [
                    ...(userPayload.studentType === 'external' ? [userPayload.participantId] : []),
                    ...userPayload.teamMembers.filter(member => member.studentType === 'external').map(member => member.participantId),
                ];
                if (attempt === 4 || error.code !== 11000 || !error.keyPattern?.participantIds || !externalIds.includes(conflictingId)) {
                    throw error;
                }
                // Regenerate identities before retrying
                const freshIdentities = buildParticipantIdentities({ email, rollNumber, teamMembers: sanitizedTeamMembers });
                if (Array.isArray(freshIdentities.teamMembers)) {
                    freshIdentities.teamMembers = freshIdentities.teamMembers.map((m, idx) => ({
                        ...m,
                        accommodation: sanitizedTeamMembers[idx]?.accommodation || false,
                        needAccommodation: sanitizedTeamMembers[idx]?.needAccommodation || false,
                    }));
                }
                Object.assign(userPayload, freshIdentities);
            }
        }

        res.status(201).json({
            message: "Account created successfully.",
            email: user.email,
            participants: [
                { 
                    name: user.name, 
                    studentType: user.studentType, 
                    rollNumber: user.rollNumber, 
                    participantId: user.participantId,
                    accommodation: user.accommodation || user.needAccommodation || false,
                    needAccommodation: user.accommodation || user.needAccommodation || false
                },
                ...user.teamMembers.map((member) => ({
                    name: member.name, 
                    studentType: member.studentType, 
                    rollNumber: member.rollNumber, 
                    participantId: member.participantId,
                    accommodation: member.accommodation || member.needAccommodation || false,
                    needAccommodation: member.accommodation || member.needAccommodation || false
                })),
            ]
        });

    } catch (err) {
        if (err.status === 400) return res.status(400).json({ message: err.message });
        if (err.code === 11000 && err.keyPattern?.participantIds) {
            return res.status(409).json({ message: /^26TZ[A-Z0-9]{4}$/.test(err.keyValue?.participantIds || '')
                ? 'Could not assign a unique participant ID. Please try again.'
                : 'A participant is already registered with that roll number. Please check the team details.' });
        }
        // Two requests for the same email can both pass the earlier findOne check and race to
        // create(); the unique index on email stops the second from ever being inserted, but
        // without this it would surface as an opaque 500 instead of the normal 400 the first
        // request would have gotten if it had simply arrived a moment later.
        if (err.code === 11000 && err.keyPattern?.email) {
            return res.status(400).json({ message: 'Email already registered' });
        }
        if (err.code === 11000 && err.keyPattern?.transactionId) return res.status(409).json({ message: 'This transaction ID has already been used for another registration.', code: 'DUPLICATE_TRANSACTION_ID' });
        if (err.name === 'ValidationError' && false) {
        }
        console.error('Register error:', err);
        
        // Handle Mongoose validation errors
        if (err.name === 'ValidationError') {
            return res.status(400).json({ 
                message: Object.values(err.errors).map(e => e.message).join(', ') 
            });
        }
        
        res.status(500).json({ message: 'Server error' });
    }
};

// Login
const login = async (req, res) => {
    try {
        const { password } = req.body;
        const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        if (!email || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: "Email and password are required" });
        }

        // String() + a length cap stop object payloads ({"$ne": ""}) and giant inputs reaching bcrypt/Mongo.
        const user = await User.findOne({ email: String(email) });
        // Always run one bcrypt compare, so an unknown email takes as long as a wrong password
        // and response time can't be used to discover which emails are registered.
        const match = await bcrypt.compare(password.slice(0, 128), user?.password || DUMMY_HASH);
        if (!user || !match) return res.status(400).json({ message: "Invalid email or password" });
        const token = signAccessToken(user._id);

        res.json({
            user: toPublicUser(user),
            token
        });
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ message: 'Server error' });
    }
};

module.exports = { register, login };