import { isRecord, pickNumber, pickString } from "@/lib/json";
import { RawDataDetails } from "@/components/shared/RawDataDetails";

type ProfileViewProps = {
  profile: unknown;
};

export function ProfileView({ profile }: ProfileViewProps) {
  const record = isRecord(profile) ? profile : undefined;
  const person = isRecord(record?.profile) ? record?.profile : record;
  const name = pickString(person, ["name", "full_name", "display_name"]);
  const title = pickString(person, [
    "title",
    "profile_title",
    "headline",
  ]);
  const overview = pickString(person, ["overview", "description", "summary"]);
  const skillsRaw = person?.skills;
  const skills = Array.isArray(skillsRaw)
    ? skillsRaw.filter((skill) => typeof skill === "string").join(", ")
    : pickString(person, ["skills"]);
  const rate =
    pickNumber(person, ["hourly_rate", "rate"]) ??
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
