import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import api from "../api";
import Step3Report from "../components/Step3Report";

export default function ReportPage() {
  const { id } = useParams();
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api.get(`/api/interview/${id}`).then(({ data }) => setReport(data))
      .catch((requestError) => setError(requestError.response?.data?.message || "Could not load this report."))
      .finally(() => setLoading(false));
  }, [id]);
  return <Step3Report report={report} loading={loading} error={error} />;
}
