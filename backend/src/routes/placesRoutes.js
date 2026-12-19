import { Router } from "express";
import { getPlace, reversePlace, searchPlaces } from "../controllers/placesController.js";

const router = Router();

router.get("/autocomplete", searchPlaces);
router.get("/details", getPlace);
router.get("/reverse", reversePlace);

export default router;
