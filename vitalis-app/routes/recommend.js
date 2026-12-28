const express = require("express");
const { requireAuth } = require("../middleware/auth");
const {
  getAllDiseasesList,
  recommendHospitalsForDisease,
} = require("../services/diseaseRecommendationService");

const router = express.Router();
router.use(requireAuth);

router.get("/diseases", (req, res) => {
  try {
    const diseases = getAllDiseasesList();
    res.json({ diseases });
  } catch (err) {
    console.error("[Recommend Diseases Error]:", err);
    res.status(500).json({ error: "Failed to load disease ontology." });
  }
});

router.post("/search", (req, res) => {
  try {
    const result = recommendHospitalsForDisease(req.body || {});
    if (result.status === "empty") {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (err) {
    console.error("[Recommend Search Error]:", err);
    res.status(500).json({ error: "Failed to compute disease-based recommendations." });
  }
});

module.exports = router;
