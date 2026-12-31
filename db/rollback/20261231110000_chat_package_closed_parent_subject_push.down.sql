-- Rolls back the PD-97 parent push that names the subject. Deploy the API rollback FIRST: an API that still asks for this template
-- key would fail to render it. Notifications already sent keep their text (rendered at send time).
delete from chat.notification_template where key = 'package_closed_parent_subject';
