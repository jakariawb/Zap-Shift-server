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
    console.log(req.headers.authorization)
    const token = req.headers.authorization
    if (!token) {
        return res.status(401).send({ message: "unauthorized access" })
    }
    try {
        const idToken = token.split(' ')[1]
        const decoded = await getAuth().verifyIdToken(idToken)

        req.decoded = decoded;
        res.decoded_email = decoded.email
    }
    catch (err) {
        console.log("verify errpr", err)
        return res.status(401).send({ message: "unauthorized access" })
    }
    next()

}

// firebase admin 

const { initializeApp, cert } = require("firebase-admin/app");
const admin = require("firebase-admin");



const decoded = Buffer.from(process.env.KEY_CONVET, 'base64').toString('utf8')
const serviceAccount = JSON.parse(decoded);
initializeApp({
    credential: cert(serviceAccount),
});


const crypto = require("crypto");
const { send } = require("process");
const { request } = require("https");
const { emit } = require("cluster");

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

async function run() {
    try {
        // Connect the client to the server	(optional starting in v4.7)
        await client.connect();

        const myDB = client.db("zap-shift-db")
        const userCollection = myDB.collection("user")
        const collectionDb = myDB.collection("myCollectionDb")
        const paymentCollectionInfo = myDB.collection("paymentInfo")
        const riderCollection = myDB.collection("rider")
        const riderImageUrl = myDB.collection("photo")
        const B_A_Riders = myDB.collection("B_A_Riders")
        const trackingsCollaction = myDB.collection("trackingsCollaction")

        // await trackingsCollaction.createIndex({ trackingId: 1, status: 1 }, { unique: true });
        const verifyAdmin = async (req, res, next) => {
            const email = req.decoded.email;

            const user = await userCollection.findOne({ email });

            if (!user || user.role !== "admin") {
                return res.status(403).send({
                    message: "Forbidden Access"
                });
            }

            next();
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
            const { status, district, workStatus } = req.query
            const query = {}

            if (status) {
                query.status = status;
            }
            if (district) {
                query.district = { $regex: `^${district}$`, $options: 'i' } // case-insensitive exact match
            }
            if (workStatus) {
                query.workStatus = workStatus
            }

            const cursor = await B_A_Riders.find(query).sort({ createdAt: -1 }).toArray()
            res.send(cursor)
        })

        //B_A_Rider ete acction
        app.delete("/B_A_Riders/:id", async (req, res) => {
            const id = req.params.id;
            const query = { _id: new ObjectId(id) }
            const ruselt = await B_A_Riders.deleteOne(query)
            res.send(ruselt)
        })

        //B_A_Rider Data post

        app.post("/B_A_Rider", async (req, res) => {
            const riderData = req.body;
            riderData.status = "pending"
            const result = await B_A_Riders.insertOne(riderData);
            console.log(result)
            res.send(result);
        })
        //B_A_Rider data update
        app.patch("/B_A_Riderss/:id", verifyFBTken, async (req, res) => {
            const status = req.body.status;
            const id = req.params.id;
            const query = { _id: new ObjectId(id) };
            const updateDoc = {
                $set: {
                    status: status,
                    workStatus: "available"
                }
            }
            const result = await B_A_Riders.updateOne(query, updateDoc);
            if (status === "approved") {
                const email = req.body.email;
                console.log("email", email)
                const query = { email }
                const updateDoc = {
                    $set: {
                        role: "rider"
                    }

                }
                const userResult = await userCollection.updateOne(query, updateDoc)

                res.send(result, userResult);
            }

        })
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
                            from: "trackings",
                            localField: "trackingId",
                            foreignField: "trackingId",
                            as: "parcel_trackings"
                        }
                    },
                    // {
                    //     $unwind: "$parcel_trackings"
                    // },
                    
                    //    { $match: {
                    //         "parcel_trackings.delevery_status": "Drop_up"
                    //     }},
                    //     {
                    //         $project:{
                    //             parcel_trackings: 0
                    //         }
                    //     }
                    
                ]
                const result = await collectionDb.aggregate(pipeline).toArray()
                res.send(result)
            } catch (error) {
                console.log(error)
                res.status(500).send({ message: "Something went wrong", error: error.message })
            }
        })
        app.patch("/users/:id", verifyFBTken, verifyAdmin, async (req, res) => {
            const id = req.params.id;
            const userRole = req.body.role;
            const filter = { _id: new ObjectId(id) }
            const userRoleInfo = {
                $set: {
                    role: userRole
                }
            }
            const result = await userCollection.updateOne(filter, userRoleInfo)
            console.log("user role update result", result)
            res.send(result)
        })
        app.get("/users/:email/role", async (req, res) => {
            const email = req.params.email;
            const query = { email }
            const user = await userCollection.findOne(query)
            res.send({ role: user?.role || "user" })
        })
        // user data get for admin and user
        app.get("/users", verifyFBTken, async (req, res) => {
            const searchText = req.query.searchText
            const query = {}
            if (searchText) {
                // query.displayName = { $regex: searchText ,$options: 'i'}
                query.$or = [
                    { displayName: { $regex: searchText, $options: "i" } },
                    { email: { $regex: searchText, $options: 'i' } }
                ]
            }

            // const user = req.body;
            const cursor = userCollection.find(query)
            const result = await cursor.toArray()
            res.send(result)
        })
        // user Collection 
        app.post("/user", async (req, res) => {
            const user = req.body
            user.role = 'user'
            const email = user.email
            const userExists = await userCollection.findOne({ email })

            if (userExists) {
                return res.send({ message: "user all ready exist" })
            }
            const userResult = await userCollection.insertOne(user)
            res.send(userResult)
        })
        app.delete("/user/:id", async (req, res) => {
            try {
                const id = req.params.id
                const query = { _id: new ObjectId(id) }
                const result = await userCollection.deleteOne(query)
                res.send(result)
            } catch (error) {
                console.log(error)
            }
        })
        app.get("/parcels", async (req, res) => {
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
                const cursor = await collectionDb.find(query)
                const result = await cursor.toArray()
                res.send(result)
            } catch (error) {
                res.status(403).send({ message: "hello" })
            }

        }

        )
        app.get('/parcels/:id', async (req, res) => {
            const id = req.params.id
            const query = { _id: new ObjectId(id) }
            const result = await collectionDb.findOne(query)
            res.send(result)
        })

        app.post("/parcels", async (req, res) => {
            const parcel = req.body;
            //parcel creatad time
            const trackingId = generateTrackingId()
            parcel.creatdAt = new Date()
            parcel.trackingId = trackingId
            logTracking(trackingId, "parcel_tracking")
            const result = await collectionDb.insertOne(parcel)
            res.send(result)
        })
        app.get("/parcel/delevery_status/status", async (req, res) => {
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
        })

        app.patch("/parcels/:id/status", async (req, res) => {
            const { delevery_status, trackingId } = req.body;
            const query = { _id: new ObjectId(req.params.id) }
            console.log(query)
            const updateStatus = {
                $set: {
                    delevery_status: delevery_status
                }
            }
            const result = await collectionDb.updateOne(query, updateStatus)


            if (delevery_status === "Drop_up") {
                const parcel = await collectionDb.findOne(query)
                if (parcel?.riderId) {
                    const riderQuery = { _id: new ObjectId(parcel.riderId) }
                    const updateRiderWorkStatus = {
                        $set: {
                            workStatus: "available"
                        }
                    }
                    await B_A_Riders.updateOne(riderQuery, updateRiderWorkStatus)

                }
                logTracking(trackingId, delevery_status)

            }
            res.send(result)
        })

        app.delete("/parcels/:id", async (req, res) => {
            const id = req.params.id;
            const result = await collectionDb.deleteOne({
                _id: new ObjectId(id),
            })
            res.send(result)
        })
        // parce patch
        app.patch("/parcels/assign/:id", async (req, res) => {
            try {
                const { riderId, riderName, riderEmail, riderPhone } = req.body;
                const id = req.params.id
                const query = { _id: new ObjectId(id) }
                const parcel = await collectionDb.findOne(query)
                const trackingId = parcel.trackingId
                const ParcelUpdateDoc = {
                    $set: {
                        delevery_status: "delevery-assigned",
                        riderId: riderId,
                        riderName: riderName,
                        riderEmail: riderEmail,
                        riderPhone: riderPhone,
                        // trackingId: trackingId 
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
                logTracking(trackingId, "delevery-assigned")
                res.send(riderDataUpdateResult)
            } catch (error) {
                console.log(error, "all function not run")
            }
        })

        // parcel payment
        app.post('/create-payment-session', async (req, res) => {
            try {
                const paymentInfo = req.body;
                const payAmount = parseInt(paymentInfo.cost) * 100;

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
                            // Provide the exact Price ID (for example, price_1234) of the product you want to sell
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
            }
        })
        // payment api and token verify 
        app.get("/paymentSuccess", verifyFBTken, async (req, res) => {
            const email = req.query.email;
            const query = {}
            console.log(req.headers)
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
        })

        app.patch("/payment-section", async (req, res) => {
            try {
                const section = req.query.section;

                const session = await stripe.checkout.sessions.retrieve(section);
                const transactionId = session.payment_intent;
                const query = { transactionId: transactionId }
                const paymentExist = await paymentCollectionInfo.findOne(query)

                if (paymentExist) {
                    return res.send({
                        message: "Payment already completed",
                        transactionId,
                        trackingId: paymentExist.trackingId

                    })
                }

                const trackingId = session.metadata.trackingId;
                if (session.payment_status === "paid") {
                    const parcelId = session.metadata.parcelId;

                    const filter = { _id: new ObjectId(parcelId) };

                    const updateDoc = {
                        $set: {
                            payment_status: "paid",
                            delevery_status: "pending",

                        },
                    };
                    const result = await collectionDb.updateOne(filter, updateDoc);
                    logTracking(trackingId, 'pending')
                    const sessionPaymentInfo = {
                        parcelId: session.metadata.parcelId,
                        customerEmail: session.customer_email,
                        expiresAt: session.expires_at,
                        metadata: session.metadata.parcelId,
                        paymentIntent: session.payment_intent,
                        paymentMethodTypes: session.payment_method_types,
                        currency: session.currency,
                        paymentStatus: session.payment_status,
                        amountTotal: session.amount_total,
                        paidAt: new Date(),
                        trackingId: trackingId,
                    };
                    logTracking(trackingId, "parcel_paid")
                    const paymentResult = await paymentCollectionInfo.insertOne(sessionPaymentInfo);


                    res.send({
                        paymentResult,
                        trackingId: trackingId,
                        modifyParcel: result,
                        paymentIntent: session.payment_intent,
                        customerEmail: session.customer_email,
                        parcelId: session.metadata.parcelId,
                        amountTotal: session.amount_total,
                        currency: session.currency,
                    });
                }



            } catch (error) {
                console.error("Payment Route Error:", error);

                return res.status(500).send({
                    message: error.message,
                });
            }
        });

        // app.post("/create-checkout-session", async (req, res) => {
        //     const paymentInfo = req.body;
        //     const payment = parseInt(paymentInfo.cost) * 100;
        //     const session = await stripe.checkout.sessions.create({
        //         line_items: [
        //             {
        //                 // Provide the exact Price ID (for example, price_1234) of the product you want to sell
        //                 price_data: {
        //                     currency: 'usd',
        //                     unit_amount: payment,
        //                     product_data: {
        //                         name: paymentInfo.parcelName
        //                     }

        //                 },
        //                 quantity: 1,
        //             },
        //         ],
        //         customer_email: paymentInfo.senderEmail,
        //         mode: 'payment',
        //         success_url: `${process.env.YOUR_DOMAIN}/dashboard/payment-success`,
        //         cancel_url: `${process.env.YOUR_DOMAIN}/dashboard/payment-censel`,
        //     });
        //     res.send({ url: session.url })

        // })




        // parcel racking id gate

        app.get("/tracking/:id/log", async (req, res) => {
            const trackingId = req.params.id
            const query = { trackingId }
            const result = await trackingsCollaction.find(query).toArray()
            res.send(result)
        })

        // await client.db("admin").command({ ping: 1 });
        console.log("Pinged your deployment. You successfully connected to MongoDB!");
    } finally {
        // Ensures that the client will close when you finish/error


    }
}
run().catch(console.dir);


app.get("/", (req, res) => {
    res.send("Hello")
})
app.listen(port, () => {
    console.log(`example app listening on  port ${port}`)
})