import { isRecord, pickNumber, pickString } from "@/lib/json";
import { displayValue, record as fields } from "@/components/shared/records";
import { RawDataDetails } from "@/components/shared/RawDataDetails";

type ProfileViewProps = {
  profile: unknown;
};

export function ProfileView({ profile }: ProfileViewProps) {
  const record = isRecord(profile) ? profile : undefined;
  const profileData = isRecord(record?.profile) ? record.profile : record;
  const details = isRecord(profileData?.data) ? profileData.data : profileData;
  const person = isRecord(details?.personalData) ? details.personalData : details;
  const name = pickString(person, ["name", "full_name", "display_name"]) ??
    [person?.firstName, person?.lastName].filter(v => typeof v === "string").join(" ");
  const title = pickString(person, [
    "title",
    "profile_title",
    "headline",
  ]);
  const overview = pickString(person, ["overview", "description", "summary"]);
  const skillsRaw = details?.skills ?? person?.skills;
  const skills = Array.isArray(skillsRaw)
    ? skillsRaw.map(skill => typeof skill === "string" ? skill :
        pickString(fields(skill), ["prettyName", "skill", "name"])).filter(Boolean).join(", ")
    : pickString(person, ["skills"]);
  const rate =
    displayValue(person?.chargeRate) ?? pickNumber(person, ["hourly_rate", "rate"]) ??
    pickString(person, ["hourly_rate", "rate"]);

  if (!record) {
    return (
      <>
        <h2>Profile and earnings</h2>
        <p className="help">No profile data yet.</p>
      </>
    );
  }

  return (
    <>
      <h2>Profile and earnings</h2>
      {name ? (
        <p className="help">
          <strong>Name:</strong> {name}
        </p>
      ) : null}
      {title ? (
        <p className="help">
          <strong>Title:</strong> {title}
        </p>
      ) : null}
      {overview ? (
        <p className="help">
          <strong>Overview:</strong> {overview}
        </p>
      ) : null}
      {skills ? (
        <p className="help">
          <strong>Skills:</strong> {skills}
        </p>
      ) : null}
      {rate !== undefined ? (
        <p className="help">
          <strong>Hourly rate:</strong> {rate}
        </p>
      ) : null}
      <RawDataDetails payload={profile} />
    </>
  );
}
