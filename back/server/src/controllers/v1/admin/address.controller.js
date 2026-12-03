import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { catchAsync, validateQuery } from "../../../utils/catchAsync.js";
import { checkPermission } from "../../../middlewares/checkPermission.middleware.js";
import { barangaysQuerySchema } from "../../../validators/address.validator.js";

/**
 * CR-059 — the Philippine address list's barangays (PSGC), one city at a time,
 * for the venue form. The whole list is 6.6 MB, so it stays here instead of
 * being downloaded by the browser (the regions, provinces and cities are small
 * and still ship with the Admin app). Permission: venues / list (read).
 *
 *   GET /barangays?city=<citymunCode>  → { barangays: [{ code, name }] } (PSGC spelling)
 */
const router = express.Router();

const DATA_FILE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../data/address/refbrgy.json"
);

let byCity = null;
/** citymunCode → [{ code, name }], read and grouped once. */
const barangaysByCity = () => {
  if (!byCity) {
    byCity = fs
      .readFile(DATA_FILE, "utf8")
      .then((text) => {
        const map = new Map();
        for (const b of JSON.parse(text)) {
          const list = map.get(b.citymunCode) || [];
          list.push({ code: b.brgyCode, name: b.brgyDesc });
          map.set(b.citymunCode, list);
        }
        return map;
      })
      .catch((err) => {
        byCity = null; // try again next time
        throw err;
      });
  }
  return byCity;
};

router.get(
  "/barangays",
  checkPermission("venues", "list", "read"),
  validateQuery(barangaysQuerySchema),
  catchAsync(async (req, res) => {
    const map = await barangaysByCity();
    // Static reference data: let the browser keep it for a day
    res.set("Cache-Control", "private, max-age=86400");
    return res.sendSuccess("Barangays", { barangays: map.get(req.query.city) || [] });
  })
);

export default router;
