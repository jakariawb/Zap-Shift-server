
const express = require("express")
const cors = require("cors")
const app = express()
require("dotenv").config();
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const port = process.env.PORT || 2000;
const stripe = require('stripe')(process.env.STRIP_SECRET);
const { getAuth } = require("firebase-admin/auth");
app.use(cors())
app.use(express.json())

// token verify and send client side//

const verifyFBTken = async (req, res, next) => {
    const token = req.headers.authorization
    if (!token || !token.startsWith("Bearer ")) {
        return res.status(401).send({ message: "unauthorized access" })
    }
    try {
        const idToken = token.split(' ')[1]
        if (!idToken) {
            return res.status(401).send({ message: "unauthorized access" })
        }
        const decoded = await getAuth().verifyIdToken(idToken)

        req.decoded = decoded;
        req.decoded_email = decoded.email
    }
    catch (err) {
        console.log("verify error", err)
        return res.status(401).send({ message: "unauthorized access" })
    }
    next()

}

// firebase admin

const { initializeApp, cert } = require("firebase-admin/app");
const admin = require("firebase-admin");

// avoid re-initializing firebase app on every cold start / hot reload
if (!admin.apps.length) {
    if (!process.env.KEY_CONVET) {
        throw new Error("Missing KEY_CONVET environment variable");
    }
    const decoded = Buffer.from(process.env.KEY_CONVET, 'base64').toString('utf8')
    const serviceAccount = JSON.parse(decoded);
    initializeApp({
        credential: cert(serviceAccount),
    });
}

const crypto = require("crypto");

function generateTrackingId() {
    const random = crypto.randomBytes(4).toString("hex").toUpperCase();
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");

    return `ZS-${date}-${random}`;
}

const uri = `mongodb://${process.env.DB_NAME}:${process.env.DB_PASS}@ac-mtmgpz4-shard-00-00.2kiuxiv.mongodb.net:27017,ac-mtmgpz4-shard-00-01.2kiuxiv.mongodb.net:27017,ac-mtmgpz4-shard-00-02.2kiuxiv.mongodb.net:27017/?ssl=true&replicaSet=atlas-8375j8-shard-0&authSource=admin&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});

// ---- collections are declared here (top-level) so every route can use them ----
const myDB = client.db("zap-shift-db")
const userCollection = myDB.collection("user")
const collectionDb = myDB.collection("myCollectionDb")
const paymentCollectionInfo = myDB.collection("paymentInfo")
const riderCollection = myDB.collection("rider")
const riderImageUrl = myDB.collection("photo")
const B_A_Riders = myDB.collection("B_A_Riders")
const trackingsCollaction = myDB.collection("trackingsCollaction")

// ---- connection guard: make sure MongoDB is connected before ANY route runs ----
let isConnected = false;
let connectingPromise = null;

async function ensureDBConnected() {
    if (isConnected) return;
    if (!connectingPromise) {
        connectingPromise = client
            .connect()
            .then(() => {
                isConnected = true;
                console.log("Pinged your deployment. You successfully connected to MongoDB!");
            })
            .catch((err) => {
                connectingPromise = null;
                throw err;
            });
    }
    await connectingPromise;
}

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const isValidObjectId = (id) => ObjectId.isValid(id);

// this runs before every request and waits for MongoDB to be ready
app.use(async (req, res, next) => {
    try {
        await ensureDBConnected();
        next();
    } catch (error) {
        console.log("DB connection error:", error);
        res.status(500).send({ message: "Database connection failed" });
    }
});

const verifyAdmin = async (req, res, next) => {
    try {
        const email = req.decoded?.email;
        if (!email) {
            return res.status(401).send({ message: "unauthorized access" });
        }

        const user = await userCollection.findOne({ email });

        if (!user || user.role !== "admin") {
            return res.status(403).send({
                message: "Forbidden Access"
            });
        }

        next();
    } catch (error) {
        console.error("verifyAdmin error:", error);
        res.status(500).send({ message: "Internal server error" });
    }
};

const logTracking = async (trackingId, status) => {
    try {
        const log = {
            trackingId,
            status,
            details: status.split("-").join(' '),
            creatdAt: new Date()
        }
        const result = await trackingsCollaction.insertOne(log)
        return result
    } catch (error) {
        if (error.code === 11000) {
            console.log(`Duplicate tracking event skipped: ${trackingId} (${status})`)
            return
        }
        throw error
    }
}

app.get("/B_A_Riders", async (req, res) => {
    try {
        const { status, district, workStatus } = req.query
        const query = {}

        if (status) {
            query.status = status;
        }
        if (district) {
            query.district = { $regex: `^${escapeRegex(district)}$`, $options: 'i' } // case-insensitive exact match
        }
        if (workStatus) {
            query.workStatus = workStatus
        }

        const cursor = await B_A_Riders.find(query).sort({ createdAt: -1 }).toArray()
        res.send(cursor)
    } catch (error) {
        console.error("GET /B_A_Riders error:", error);
        res.status(500).send({ message: "Failed to fetch riders", error: error.message });
    }
})

//B_A_Rider ete acction
app.delete("/B_A_Riders/:id", async (req, res) => {
    try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
            return res.status(400).send({ message: "Invalid rider id" });
        }
        const query = { _id: new ObjectId(id) }
        const ruselt = await B_A_Riders.deleteOne(query)
        res.send(ruselt)
    } catch (error) {
        console.error("DELETE /B_A_Riders/:id error:", error);
        res.status(500).send({ message: "Failed to delete rider", error: error.message });
    }
})

//B_A_Rider Data post

app.post("/B_A_Rider", async (req, res) => {
    try {
        const riderData = { ...req.body };
        riderData.status = "pending";
        riderData.createdAt = riderData.createdAt || new Date();
        const result = await B_A_Riders.insertOne(riderData);
        console.log(result)
        res.send(result);
    } catch (error) {
        console.error("POST /B_A_Rider error:", error);
        res.status(500).send({ message: "Failed to create rider application", error: error.message });
    }
})
//B_A_Rider data update
const handleRiderStatusUpdate = async (req, res) => {
    try {
        const status = req.body.status;
        const id = req.params.id;
        if (!isValidObjectId(id)) {
            return res.status(400).send({ message: "Invalid rider id" });
        }
        if (!status) {
            return res.status(400).send({ message: "status is required" });
        }
        const query = { _id: new ObjectId(id) };
        const setFields = { status };
        if (status === "approved") {
            setFields.workStatus = "available";
        }
        const updateDoc = { $set: setFields };
        const result = await B_A_Riders.updateOne(query, updateDoc);

        let userResult = null;
        if (status === "approved") {
            let email = req.body.email;
            if (!email) {
                const rider = await B_A_Riders.findOne(query);
                email = rider?.email;
            }
            if (email) {
                userResult = await userCollection.updateOne(
                    { email },
                    { $set: { role: "rider" } }
                );
            }
        }

        return res.send({
            ...result,
            ...(userResult ? { userResult } : {})
        });
    } catch (error) {
        console.error("PATCH /B_A_Riderss/:id error:", error);
        return res.status(500).send({ message: "Failed to update rider status", error: error.message });
    }
};
app.patch("/B_A_Riderss/:id", verifyFBTken, handleRiderStatusUpdate);
app.patch("/B_A_Riders/:id", verifyFBTken, handleRiderStatusUpdate);

app.get("/B_A_Rider/par-day-delivery", async (req, res) => {
    try {
        const riderEmail = req.query.email
        if (!riderEmail) {
            return res.status(400).send({ message: "email query param is required" });
        }
        const pipeline = [
            {
                $match: {
                    riderEmail: riderEmail,
                    delevery_status: "Drop_up"

                }

            },
            {
                $lookup: {
                    from: "trackingsCollaction",
                    localField: "trackingId",
                    foreignField: "trackingId",
                    as: "parcel_trackings"
                }
            },
        ]
        const result = await collectionDb.aggregate(pipeline).toArray()
        res.send(result)
    } catch (error) {
        console.log(error)
        res.status(500).send({ message: "Something went wrong", error: error.message })
    }
})
app.patch("/users/:id", verifyFBTken, verifyAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
            return res.status(400).send({ message: "Invalid user id" });
        }
        const userRole = req.body.role;
        if (!userRole) {
            return res.status(400).send({ message: "role is required" });
        }
        const filter = { _id: new ObjectId(id) }
        const userRoleInfo = {
            $set: {
                role: userRole
            }
        }
        const result = await userCollection.updateOne(filter, userRoleInfo)
        console.log("user role update result", result)
        res.send(result)
    } catch (error) {
        console.error("PATCH /users/:id error:", error);
        res.status(500).send({ message: "Failed to update user role", error: error.message });
    }
})
app.get("/users/:email/role", async (req, res) => {
    try {
        const email = req.params.email;
        const query = { email }
        const user = await userCollection.findOne(query)
        res.send({ role: user?.role || "user" })
    } catch (error) {
        console.error("GET /users/:email/role error:", error);
        res.status(500).send({ message: "Failed to fetch user role", error: error.message });
    }
})
// user data get for admin and user
app.get("/users", verifyFBTken, async (req, res) => {
    try {
        const searchText = req.query.searchText
        const query = {}
        if (searchText) {
            const safeSearch = escapeRegex(searchText);
            query.$or = [
                { displayName: { $regex: safeSearch, $options: "i" } },
                { email: { $regex: safeSearch, $options: 'i' } }
            ]
        }

        const cursor = userCollection.find(query)
        const result = await cursor.toArray()
        res.send(result)
    } catch (error) {
        console.error("GET /users error:", error);
        res.status(500).send({ message: "Failed to fetch users", error: error.message });
    }
})
// user Collection
app.post("/user", async (req, res) => {
    try {
        const user = { ...req.body }
        user.role = 'user'
        const email = user.email
        if (!email) {
            return res.status(400).send({ message: "email is required" });
        }
        const userExists = await userCollection.findOne({ email })

        if (userExists) {
            return res.send({ message: "user all ready exist" })
        }
        const userResult = await userCollection.insertOne(user)
        res.send(userResult)
    } catch (error) {
        console.error("POST /user error:", error);
        res.status(500).send({ message: "Failed to create user", error: error.message });
    }
})
app.delete("/user/:id", async (req, res) => {
    try {
        const id = req.params.id
        if (!isValidObjectId(id)) {
            return res.status(400).send({ message: "Invalid user id" });
        }
        const query = { _id: new ObjectId(id) }
        const result = await userCollection.deleteOne(query)
        res.send(result)
    } catch (error) {
        console.log(error)
        res.status(500).send({ message: "Failed to delete user", error: error.message });
    }
})
app.get("/parcels", async (req, res) => {
    try {
        const query = {}

        const { email, delevery_status } = req.query;

        if (email) {
            query.senderEmail = email
        }
        if (delevery_status) {
            query.delevery_status = delevery_status
        }
        const options = { sort: { creatdAt: -1 } }
        const cursor = collectionDb.find(query, options)
        const result = await cursor.toArray()
        res.send(result)
    } catch (error) {
        console.error("GET /parcels error:", error);
        res.status(500).send({ message: "Failed to fetch parcels", error: error.message });
    }
})

app.get("/parcels/rider", async (req, res) => {
    try {
        const { riderEmail, delevery_status } = req.query
        const query = {}
        if (riderEmail) {
            query.riderEmail = riderEmail
        }
        if (delevery_status !== "Drop_up") {
            query.delevery_status = { $nin: ["Drop_up"] }
        }
        else {

            query.delevery_status = delevery_status
        }
        const cursor = collectionDb.find(query)
        const result = await cursor.toArray()
        res.send(result)
    } catch (error) {
        res.status(500).send({ message: "Failed to fetch rider parcels", error: error.message })
    }

}

)
app.get('/parcels/:id', async (req, res) => {
    try {
        const id = req.params.id
        if (!isValidObjectId(id)) {
            return res.status(400).send({ message: "Invalid parcel id" });
        }
        const query = { _id: new ObjectId(id) }
        const result = await collectionDb.findOne(query)
        res.send(result)
    } catch (error) {
        console.error("GET /parcels/:id error:", error);
        res.status(500).send({ message: "Failed to fetch parcel", error: error.message });
    }
})

app.post("/parcels", async (req, res) => {
    try {
        const parcel = { ...req.body };
        //parcel creatad time
        const trackingId = generateTrackingId()
        parcel.creatdAt = new Date()
        parcel.trackingId = trackingId
        const result = await collectionDb.insertOne(parcel)
        await logTracking(trackingId, "parcel_tracking")
        res.send(result)
    } catch (error) {
        console.error("POST /parcels error:", error);
        res.status(500).send({ message: "Failed to create parcel", error: error.message });
    }
})
app.get("/parcel/delevery_status/status", async (req, res) => {
    try {
        const pipeline = [
            {
                $group: {
                    _id: "$delevery_status",
                    count: { $sum: 1 }
                }
            }
        ]
        const pipelineResult = await collectionDb.aggregate(pipeline).toArray()
        res.send(pipelineResult)
    } catch (error) {
        console.error("GET /parcel/delevery_status/status error:", error);
        res.status(500).send({ message: "Failed to fetch delivery stats", error: error.message });
    }
})

app.patch("/parcels/:id/status", async (req, res) => {
    try {
        const { delevery_status, trackingId } = req.body;
        const id = req.params.id;
        if (!isValidObjectId(id)) {
            return res.status(400).send({ message: "Invalid parcel id" });
        }
        if (!delevery_status) {
            return res.status(400).send({ message: "delevery_status is required" });
        }
        const query = { _id: new ObjectId(id) }
        const updateStatus = {
            $set: {
                delevery_status: delevery_status
            }
        }
        const result = await collectionDb.updateOne(query, updateStatus)
        const parcel = await collectionDb.findOne(query)

        if (delevery_status === "Drop_up" && parcel?.riderId && isValidObjectId(parcel.riderId)) {
            const riderQuery = { _id: new ObjectId(parcel.riderId) }
            const updateRiderWorkStatus = {
                $set: {
                    workStatus: "available"
                }
            }
            await B_A_Riders.updateOne(riderQuery, updateRiderWorkStatus)
        }

        const resolvedTrackingId = trackingId || parcel?.trackingId;
        if (resolvedTrackingId) {
            await logTracking(resolvedTrackingId, delevery_status)
        }

        res.send(result)
    } catch (error) {
        console.error("PATCH /parcels/:id/status error:", error);
        res.status(500).send({ message: "Failed to update parcel status", error: error.message });
    }
})

app.delete("/parcels/:id", async (req, res) => {
    try {
        const id = req.params.id;
        if (!isValidObjectId(id)) {
            return res.status(400).send({ message: "Invalid parcel id" });
        }
        const result = await collectionDb.deleteOne({
            _id: new ObjectId(id),
        })
        res.send(result)
    } catch (error) {
        console.error("DELETE /parcels/:id error:", error);
        res.status(500).send({ message: "Failed to delete parcel", error: error.message });
    }
})
// parce patch
app.patch("/parcels/assign/:id", async (req, res) => {
    try {
        const { riderId, riderName, riderEmail, riderPhone } = req.body;
        const id = req.params.id
        if (!isValidObjectId(id) || !isValidObjectId(riderId)) {
            return res.status(400).send({ message: "Invalid parcel or rider id" });
        }
        const query = { _id: new ObjectId(id) }
        const parcel = await collectionDb.findOne(query)
        if (!parcel) {
            return res.status(404).send({ message: "Parcel not found" });
        }
        const trackingId = parcel.trackingId
        const ParcelUpdateDoc = {
            $set: {
                delevery_status: "delevery-assigned",
                riderId: riderId,
                riderName: riderName,
                riderEmail: riderEmail,
                riderPhone: riderPhone,
            }
        }
        const parcelUpdateResultInfo = await collectionDb.updateOne(query, ParcelUpdateDoc)

        console.log(parcelUpdateResultInfo)
        //upadate rider data
        const riderQuery = { _id: new ObjectId(riderId) }
        const updateRiderDoc = {

            $set: { workStatus: "in-very" }

        }
        const riderDataUpdateResult = await B_A_Riders.updateOne(riderQuery, updateRiderDoc)
        console.log(riderDataUpdateResult)
        if (trackingId) {
            await logTracking(trackingId, "delevery-assigned")
        }
        res.send(riderDataUpdateResult)
    } catch (error) {
        console.log(error, "all function not run")
        res.status(500).send({ message: "Failed to assign rider", error: error.message })
    }
})

// parcel payment
app.post('/create-payment-session', async (req, res) => {
    try {
        const paymentInfo = req.body;
        const payAmount = Math.round(Number(paymentInfo.cost) * 100);
        if (!Number.isFinite(payAmount) || payAmount <= 0) {
            return res.status(400).send({ message: "Invalid payment cost" });
        }

        const session = await stripe.checkout.sessions.create({
            line_items: [
                {
                    price_data: {
                        currency: "USD",

                        unit_amount: payAmount,
                        product_data: {
                            name: paymentInfo.parcelName,


                        }
                    },
                    quantity: 1,
                },
            ],
            mode: 'payment',
            metadata: {
                parcelId: paymentInfo.parcelId,
                trackingId: paymentInfo.trackingId


            },

            customer_email: paymentInfo.senderEmail,
            success_url: `${process.env.YOUR_DOMAIN}/dashboard/payment-success?section={CHECKOUT_SESSION_ID}`,
            cancel_url: `${process.env.YOUR_DOMAIN}/dashboard/payment-censel`,
        });
        console.log("section stripe", session.metadata.parcelId)


        res.send({ url: session.url })
    } catch (error) {
        console.log(error)
        res.status(500).send({ message: "Failed to create payment session", error: error.message })
    }
})
// payment api and token verify
app.get("/paymentSuccess", verifyFBTken, async (req, res) => {
    try {
        const email = req.query.email;
        const query = {}
        if (email) {
            query.customerEmail = email;

            //check email address

            if (email !== req.decoded.email) {
                return res.status(403).send({ message: "your are not a valide parsone" })
            }
        }
        const cursor = paymentCollectionInfo.find(query);
        const result = await cursor.toArray();
        res.send(result)
    } catch (error) {
        console.error("GET /paymentSuccess error:", error);
        res.status(500).send({ message: "Failed to fetch payment history", error: error.message });
    }
})

app.patch("/payment-section", async (req, res) => {
    try {
        const section = req.query.section;
        if (!section) {
            return res.status(400).send({ message: "Session id is required" });
        }

        const session = await stripe.checkout.sessions.retrieve(section);
        const transactionId = session.payment_intent;
        if (transactionId) {
            const paymentExist = await paymentCollectionInfo.findOne({
                $or: [{ transactionId }, { paymentIntent: transactionId }]
            });

            if (paymentExist) {
                return res.send({
                    message: "Payment already completed",
                    transactionId,
                    paymentIntent: transactionId,
                    trackingId: paymentExist.trackingId
                });
            }
        }

        const trackingId = session.metadata?.trackingId;
        if (session.payment_status === "paid") {
            const parcelId = session.metadata?.parcelId;
            if (!isValidObjectId(parcelId)) {
                return res.status(400).send({ message: "Invalid parcel id in session metadata" });
            }

            const filter = { _id: new ObjectId(parcelId) };

            const updateDoc = {
                $set: {
                    payment_status: "paid",
                    delevery_status: "pending",

                },
            };
            const result = await collectionDb.updateOne(filter, updateDoc);
            if (trackingId) {
                await logTracking(trackingId, 'pending')
            }
            const sessionPaymentInfo = {
                parcelId: parcelId,
                customerEmail: session.customer_email,
                expiresAt: session.expires_at,
                metadata: parcelId,
                transactionId: transactionId,
                paymentIntent: session.payment_intent,
                paymentMethodTypes: session.payment_method_types,
                currency: session.currency,
                paymentStatus: session.payment_status,
                amountTotal: session.amount_total,
                paidAt: new Date(),
                trackingId: trackingId,
            };
            if (trackingId) {
                await logTracking(trackingId, "parcel_paid")
            }
            const paymentResult = await paymentCollectionInfo.insertOne(sessionPaymentInfo);


            return res.send({
                paymentResult,
                trackingId: trackingId,
                modifyParcel: result,
                paymentIntent: session.payment_intent,
                transactionId,
                customerEmail: session.customer_email,
                parcelId: parcelId,
                amountTotal: session.amount_total,
                currency: session.currency,
            });
        }

        return res.status(400).send({
            message: "Payment not completed",
            paymentStatus: session.payment_status,
        });

    } catch (error) {
        console.error("Payment Route Error:", error);

        return res.status(500).send({
            message: error.message,
        });
    }
});

// parcel racking id gate

app.get("/tracking/:id/log", async (req, res) => {
    try {
        const trackingId = req.params.id
        const query = { trackingId }
        const result = await trackingsCollaction.find(query).toArray()
        res.send(result)
    } catch (error) {
        console.error("GET /tracking/:id/log error:", error);
        res.status(500).send({ message: "Failed to fetch tracking logs", error: error.message });
    }
})

app.get("/", (req, res) => {
    res.send("Hello")
})

// local development-এ শুধু listen করবে; Vercel-এ module.exports দিয়ে চলে
if (process.env.NODE_ENV !== "production") {
    app.listen(port, () => {
        console.log(`example app listening on port ${port}`)
    })
}

module.exports = app;





