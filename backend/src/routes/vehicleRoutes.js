import { Router } from "express";
import { auth } from "../middleware/auth.js";
import { createVehicle, getMyVehicles, updateVehicleDocuments } from "../controllers/vehicleController.js";

const router = Router();

router.post("/", auth, createVehicle);
router.put("/:id/documents", auth, updateVehicleDocuments);
router.get("/", auth, getMyVehicles);

export default router;
