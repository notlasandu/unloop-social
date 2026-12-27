export default function PrivacyPage() {
  return (
    <div className="max-w-2xl mx-auto py-12 px-4">
      <h1 className="text-3xl font-bold mb-6">Privacy Policy</h1>
      <p className="text-sm text-muted-foreground mb-8">Last updated: December 27, 2026</p>

      <section className="space-y-4">
        <p>
          This app (&quot;Unloop Social&quot;) is operated by <strong>Lasandu Malawaraarachchi / Copium Builder</strong> (contact: <a href="mailto:lasandu@withunloop.com" className="underline">lasandu@withunloop.com</a>). The app uses the Facebook and Instagram Graph APIs to help manage accounts by automating replies to messages, comments, and story interactions, as well as viewing account analytics.
        </p>

        <h2 className="text-xl font-semibold mt-6">Data We Collect</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li>Facebook and Instagram profile information (username, name, account IDs)</li>
          <li>Comments made on posts and reels, and direct messages (including voice-note audio sent to our inbox)</li>
          <li>Lead details submitted through linked diagnostic, guide, or booking forms</li>
          <li>Outbound link click references and basic account engagement metrics</li>
        </ul>

        <h2 className="text-xl font-semibold mt-6">How We Use Data &amp; Automated Processing</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li>To monitor for keyword triggers and send automated or AI-assisted replies to Facebook and Instagram DMs and comments</li>
          <li>To transcribe incoming audio messages, summarize conversations, and automatically score lead readiness/interest</li>
          <li>To sync submitted diagnostic/booking leads with our internal analytics and booking workflows</li>
          <li>We do <strong>not</strong> sell your personal data to third parties</li>
        </ul>

        <h2 className="text-xl font-semibold mt-6">Third-Party Infrastructure &amp; Cross-Border Transfers</h2>
        <p>
          We share data only with trusted infrastructure and service provider categories required to operate this app—including cloud hosting &amp; database providers, AI text/scoring and audio-transcription processors, background job queues, analytics providers, and our internal lead/booking tools. Data may be processed on servers outside Sri Lanka (such as Singapore and the United States).
        </p>

        <h2 className="text-xl font-semibold mt-6">Storage, Retention &amp; Anonymisation</h2>
        <p>
          Access tokens and API keys are encrypted and stored securely. Raw webhook event logs are pruned periodically (every 14 days). You can disconnect your account at any time, which permanently removes your stored tokens and identifiable conversation records; non-identifying, anonymized style examples (with personal identifiers scrubbed) may be retained to preserve general assistant quality.
        </p>

        <h2 className="text-xl font-semibold mt-6">Your Rights (Sri Lanka PDPA)</h2>
        <p>
          In line with Sri Lanka&apos;s Personal Data Protection Act, No. 9 of 2022 (PDPA), you may request access to, correction of, or deletion/anonymisation of your personal data, or object to automated processing, free of charge (fulfilled within 1 month) by emailing <a href="mailto:lasandu@withunloop.com" className="underline">lasandu@withunloop.com</a>. You also have the right to lodge a complaint with the Data Protection Authority of Sri Lanka.
        </p>
      </section>
    </div>
  )
}
